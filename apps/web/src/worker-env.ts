// Loads settings for the worker before anything reads process.env. ENV_FILE picks another file, e.g. to run the
// worker on this PC against the cloud staging services:  $env:ENV_FILE=".env.staging"; npm run worker
// Values already set in the shell win over the file.
try { process.loadEnvFile(process.env.ENV_FILE || ".env"); } catch { /* env may come from the platform instead of a file */ }
