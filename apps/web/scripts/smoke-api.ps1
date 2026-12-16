# End-to-end smoke test for the Phase 3 admin API. Needs: dev server on :3000, seeded DB, .env present.
# Creates records prefixed "smoke-" and removes them (and its test users) at the end.
$ErrorActionPreference = "Stop"
$base = "http://localhost:3000"
$script:pass = 0; $script:fail = 0

function Check($name, $cond) { if ($cond) { $script:pass++; "  ok   $name" } else { $script:fail++; "  FAIL $name" } }

function Api($method, $path, $body, $session) {
  $args = @{ Uri = "$base$path"; Method = $method; UseBasicParsing = $true; ErrorAction = "Stop" }
  if ($session) { $args.WebSession = $session }
  if ($null -ne $body) { $args.Body = ($body | ConvertTo-Json -Depth 10); $args.ContentType = "application/json" }
  try { $r = Invoke-WebRequest @args; $code = [int]$r.StatusCode; $txt = $r.Content }
  catch { $code = [int]$_.Exception.Response.StatusCode; $txt = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() }
  $data = $null; try { $data = $txt | ConvertFrom-Json } catch {}
  [pscustomobject]@{ Code = $code; Data = $data }
}

function Login($email, $pw) {
  $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $t = (Invoke-RestMethod "$base/api/auth/csrf" -WebSession $s).csrfToken
  Invoke-WebRequest "$base/api/auth/callback/credentials" -Method Post -WebSession $s -Body @{ csrfToken = $t; email = $email; password = $pw } -MaximumRedirection 0 -ErrorAction SilentlyContinue -UseBasicParsing | Out-Null
  $s
}

$envFile = Join-Path $PSScriptRoot "..\.env"
$adminPw = ((Get-Content $envFile | Select-String '^SEED_SUPER_ADMIN_PASSWORD').Line -split '=', 2)[1].Trim('"')
$sa = Login "superadmin@testmaster.local" $adminPw

# Dev-only: the suite registers/logs in test users repeatedly; clear those limiter counters so reruns don't hit 429.
foreach ($pattern in "rl:register:*", "rl:login:smoke-*") {
  docker exec testmaster-redis-1 redis-cli --scan --pattern $pattern | ForEach-Object { if ($_) { docker exec testmaster-redis-1 redis-cli DEL $_ | Out-Null } }
}
"== Auth & RBAC"
Check "anonymous -> 401" ((Api GET "/api/admin/categories" $null $null).Code -eq 401)
$null = Api POST "/api/auth/register" @{ name = "Smoke Student"; email = "smoke-student@example.com"; password = "Passw0rdX" } $null
node "$PSScriptRoot/verify-user.mjs" smoke-student@example.com | Out-Null   # new sign-ups must confirm an emailed code first
$st = Login "smoke-student@example.com" "Passw0rdX"
Check "student -> 403/401 on admin API" ((Api GET "/api/admin/categories" $null $st).Code -in 401, 403)

"== Catalogue"
$c = Api POST "/api/admin/categories" @{ name = "Smoke Category"; status = "PUBLISHED" } $sa
Check "create category 201" ($c.Code -eq 201); $catId = $c.Data.id
Check "slug generated" ($c.Data.slug -eq "smoke-category")
Check "duplicate-name gets unique slug" ((Api POST "/api/admin/categories" @{ name = "Smoke Category" } $sa).Data.slug -eq "smoke-category-2")
Check "validation 400" ((Api POST "/api/admin/categories" @{ name = "x" } $sa).Code -eq 400)
$e = Api POST "/api/admin/examinations" @{ categoryId = $catId; name = "Smoke Exam"; status = "PUBLISHED" } $sa
Check "create examination 201" ($e.Code -eq 201); $examId = $e.Data.id
Check "examination needs real category" ((Api POST "/api/admin/examinations" @{ categoryId = "nope"; name = "Bad Exam" } $sa).Code -eq 400)
Check "paid series needs price" ((Api POST "/api/admin/series" @{ examinationId = $examId; title = "Smoke Series"; isFree = $false; pricePaise = 0 } $sa).Code -eq 400)
Check "cannot create already-published series" ((Api POST "/api/admin/series" @{ examinationId = $examId; title = "Smoke Series"; isFree = $true; status = "PUBLISHED" } $sa).Code -eq 400)
$s = Api POST "/api/admin/series" @{ examinationId = $examId; title = "Smoke Series"; isFree = $false; pricePaise = 49900 } $sa
Check "create series 201" ($s.Code -eq 201); $seriesId = $s.Data.id
Check "cannot publish empty series" ((Api PATCH "/api/admin/series/$seriesId" @{ status = "PUBLISHED" } $sa).Code -eq 409)
Check "cannot make paid series free without zeroing price" ((Api PATCH "/api/admin/series/$seriesId" @{ isFree = $true } $sa).Code -eq 400)

"== Question bank"
function Q($stmt, $correctIdx) { @{ statement = $stmt; subject = "Smoke"; topic = "T"; options = @(0..3 | % { @{ text = "$stmt opt $_"; isCorrect = ($_ -eq $correctIdx) } }) } }
$q1 = Api POST "/api/admin/questions" (Q "Smoke question one?" 1) $sa
Check "create question 201" ($q1.Code -eq 201); $q1Id = $q1.Data.id
Check "options labelled A-D, one correct" ((($q1.Data.options.label -join "") -eq "ABCD") -and (@($q1.Data.options | ? isCorrect).Count -eq 1))
$dup = Api POST "/api/admin/questions" (Q "Smoke question one?" 1) $sa
Check "duplicate detected 409" ($dup.Code -eq 409 -and $dup.Data.details.duplicateOf -eq $q1Id)
Check "no correct option -> 400" ((Api POST "/api/admin/questions" @{ statement = "Smoke bad one?"; options = @(@{ text = "a"; isCorrect = $false }, @{ text = "b"; isCorrect = $false }) } $sa).Code -eq 400)
$q2 = Api POST "/api/admin/questions" (Q "Smoke question two?" 0) $sa
$q3 = Api POST "/api/admin/questions" ((Q "Smoke draft three?" 2) + @{ status = "DRAFT" }) $sa
Check "list + filter" ((Api GET "/api/admin/questions?q=Smoke&pageSize=50" $null $sa).Data.total -ge 3)
$u = Api PATCH "/api/admin/questions/$($q3.Data.id)" @{ status = "APPROVED" } $sa
Check "approve draft question" ($u.Data.status -eq "APPROVED")

"== Tests"
$t = Api POST "/api/admin/tests" @{ seriesId = $seriesId; title = "Smoke Test 1"; durationMinutes = 30; defaultMarks = 2; defaultNegative = 0.5 } $sa
Check "create test 201" ($t.Code -eq 201); $testId = $t.Data.id
Check "cannot publish empty test" ((Api POST "/api/admin/tests/$testId/publish" $null $sa).Code -eq 409)
$structure = @{ sections = @(@{ name = "Section A" }, @{ name = "Section B" }); questions = @(
  @{ questionId = $q1Id; sectionIndex = 0 }, @{ questionId = $q2.Data.id; sectionIndex = 0 }, @{ questionId = $q3.Data.id; sectionIndex = 1; marks = 4 }) }
$r = Api PUT "/api/admin/tests/$testId/structure" $structure $sa
Check "set structure; totalMarks = 2+2+4" ($r.Code -eq 200 -and [double]$r.Data.totalMarks -eq 8)
$draft = Api POST "/api/admin/questions" ((Q "Smoke unapproved?" 0) + @{ status = "PENDING_REVIEW" }) $sa
$bad = @{ sections = @(@{ name = "A" }); questions = @(@{ questionId = $draft.Data.id; sectionIndex = 0 }) }
Check "unapproved question rejected" ((Api PUT "/api/admin/tests/$testId/structure" $bad $sa).Code -eq 400)
Check "duplicate question in test rejected" ((Api PUT "/api/admin/tests/$testId/structure" @{ sections = @(@{ name = "A" }); questions = @(@{ questionId = $q1Id; sectionIndex = 0 }, @{ questionId = $q1Id; sectionIndex = 0 }) } $sa).Code -eq 400)
$full = Api GET "/api/admin/tests/$testId" $null $sa
Check "admin view contains answers + order" ($full.Data.questions.Count -eq 3 -and $full.Data.questions[0].sortOrder -eq 1 -and ($full.Data.questions[0].question.options | ? isCorrect))
Check "publish test" ((Api POST "/api/admin/tests/$testId/publish" $null $sa).Code -eq 201)
Check "cannot edit structure while published" ((Api PUT "/api/admin/tests/$testId/structure" $structure $sa).Code -eq 409)
Check "publish series now allowed" ((Api PATCH "/api/admin/series/$seriesId" @{ status = "PUBLISHED" } $sa).Code -eq 200)
Check "public series page shows it" ((Invoke-WebRequest "$base/series/smoke-series" -UseBasicParsing).Content -match "Smoke Series")
Check "unpublishing last test drafts the series" (((Api DELETE "/api/admin/tests/$testId/publish" $null $sa).Code -eq 200) -and ((Api GET "/api/admin/series/$seriesId" $null $sa).Data.status -eq "DRAFT"))
Check "question in a test is archived, not deleted" ((Api DELETE "/api/admin/questions/$q1Id" $null $sa).Data.archived -eq $true)

"== Users"
$users = Api GET "/api/admin/users?q=smoke-student" $null $sa
$stuId = $users.Data.items[0].id
Check "list users (no password hash leaked)" ($users.Code -eq 200 -and -not ($users.Data.items[0].PSObject.Properties.Name -contains "passwordHash"))
Check "admin can suspend student" ((Api PATCH "/api/admin/users/$stuId" @{ status = "SUSPENDED" } $sa).Data.status -eq "SUSPENDED")
$st2 = Login "smoke-student@example.com" "Passw0rdX"
Check "suspended student cannot sign in" ((Invoke-RestMethod "$base/api/auth/session" -WebSession $st2).user -eq $null)
$me = (Api GET "/api/admin/users?q=superadmin" $null $sa).Data.items[0].id
Check "cannot change own role" ((Api PATCH "/api/admin/users/$me" @{ role = "STUDENT" } $sa).Code -eq 403)
$na = Api POST "/api/admin/users" @{ email = "smoke-admin@example.com"; name = "Smoke Admin"; password = "Passw0rdX"; role = "ADMIN" } $sa
Check "super admin creates admin" ($na.Code -eq 201 -and $na.Data.role -eq "ADMIN")
$ad = Login "smoke-admin@example.com" "Passw0rdX"
Check "admin can use admin API" ((Api GET "/api/admin/categories" $null $ad).Code -eq 200)
Check "admin cannot create staff" ((Api POST "/api/admin/users" @{ email = "x-smoke@example.com"; name = "Nope Nope"; password = "Passw0rdX" } $ad).Code -in 401, 403)
Check "admin cannot change another admin/role" ((Api PATCH "/api/admin/users/$($na.Data.id)" @{ role = "STUDENT" } $ad).Code -eq 403)
Check "admin cannot promote a student" ((Api PATCH "/api/admin/users/$stuId" @{ role = "ADMIN" } $ad).Code -eq 403)

"== Admin pages render with live data"
function Missing($p, $pats) { ($pats | ? { $p.Html -notmatch $_ }) -join " | " }
function Page($path, $session) { try { $r = Invoke-WebRequest "$base$path" -WebSession $session -UseBasicParsing -MaximumRedirection 0 -ErrorAction Stop; [pscustomobject]@{ Code = [int]$r.StatusCode; Html = $r.Content } } catch { [pscustomobject]@{ Code = [int]$_.Exception.Response.StatusCode; Html = "" } } }
$p = Page "/admin/exams" $sa;                 $m = Missing $p @("Smoke Category","New category","New examination"); Check "/admin/exams lists category + dialogs [code=$($p.Code) missing: $m]" ($p.Code -eq 200 -and $p.Html -match "Smoke Category" -and $p.Html -match "New category" -and $p.Html -match "New examination")
$p = Page "/admin/series?q=Smoke" $sa;        Check "/admin/series lists series with price" ($p.Code -eq 200 -and $p.Html -match "Smoke Series" -and $p.Html -match "499")
$p = Page "/admin/series/$seriesId" $sa;      $m = Missing $p @("Smoke Test 1","New test"); Check "/admin/series/:id shows tests [code=$($p.Code) missing: $m]" ($p.Code -eq 200 -and $p.Html -match "Smoke Test 1" -and $p.Html -match "New test")
$p = Page "/admin/tests/$testId" $sa;         Check "/admin/tests/:id builder renders structure" ($p.Code -eq 200 -and $p.Html -match "Import questions from a file" -and $p.Html -match "Smoke question two" -and $p.Html -match "Section B")
$p = Page "/admin/questions?q=Smoke" $sa;     $m = Missing $p @("Smoke question two","Upload a file"); Check "/admin/questions lists + filters [code=$($p.Code) missing: $m]" ($p.Code -eq 200 -and $p.Html -match "Smoke question two" -and $p.Html -match "Upload a file")
$p = Page "/admin/users?q=smoke" $sa;         Check "/admin/users lists users + staff button for super admin" ($p.Code -eq 200 -and $p.Html -match "smoke-student@example.com" -and $p.Html -match "Add staff")
$p = Page "/admin/users?q=smoke" $ad;         Check "/admin/users hides staff creation from plain admin" ($p.Code -eq 200 -and $p.Html -notmatch "Add staff")
$p = Page "/admin/audit" $sa;                 Check "/admin/audit shows actions" ($p.Code -eq 200 -and $p.Html -match "test.structure")
Check "unknown test id -> 404" ((Page "/admin/tests/does-not-exist" $sa).Code -eq 404)
Check "unknown series id -> 404" ((Page "/admin/series/does-not-exist" $sa).Code -eq 404)
$stud = Login "smoke-student@example.com" "Passw0rdX"
Check "anonymous blocked from admin pages" ((Page "/admin/questions" $null).Code -eq 307)
"== Archive / delete semantics & audit"
Check "category with exams is archived" ((Api DELETE "/api/admin/categories/$catId" $null $sa).Data.archived -eq $true)
$audit = docker exec testmaster-postgres-1 psql -U testmaster -d testmaster -t -A -c "SELECT count(*) FROM audit_logs WHERE action LIKE 'category.%' OR action LIKE 'question.%' OR action LIKE 'test.%' OR action LIKE 'series.%' OR action LIKE 'user.%';"
Check "audit log written ($audit rows)" ([int]$audit -ge 15)
$redisKeys = docker exec testmaster-redis-1 redis-cli --scan --pattern "rl:*"
Check "rate-limit counters live in Redis" ($redisKeys -match "rl:api:")

"== Cleanup"
@"
DELETE FROM test_questions WHERE "testId" IN (SELECT id FROM tests WHERE title LIKE 'Smoke%');
DELETE FROM test_sections WHERE "testId" IN (SELECT id FROM tests WHERE title LIKE 'Smoke%');
DELETE FROM tests WHERE title LIKE 'Smoke%';
DELETE FROM test_series WHERE title LIKE 'Smoke%';
DELETE FROM examinations WHERE name LIKE 'Smoke%';
DELETE FROM exam_categories WHERE name LIKE 'Smoke%';
DELETE FROM questions WHERE subject = 'Smoke' OR statement LIKE 'Smoke%';
DELETE FROM audit_logs WHERE "actorId" IN (SELECT id FROM users WHERE email LIKE 'smoke-%');
DELETE FROM users WHERE email LIKE 'smoke-%';
"@ | docker exec -i testmaster-postgres-1 psql -U testmaster -d testmaster -q -v ON_ERROR_STOP=1
"`nPassed: $script:pass  Failed: $script:fail"
exit $script:fail





