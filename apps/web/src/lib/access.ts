/** Who may start which test. Entitlements come only from verified purchases (Phase 6). */
export function canStartTest(i: { seriesIsFree: boolean; testIsFreePreview: boolean; hasEntitlement: boolean; hasPass?: boolean; isStaff: boolean }): boolean {
  return i.isStaff || i.seriesIsFree || i.testIsFreePreview || i.hasEntitlement || !!i.hasPass;
}
