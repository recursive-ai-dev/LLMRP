# CI Configuration

`ci.yml` — GitHub Actions workflow: builds every package and runs all test
suites (legion-core, berserker, integration harness) on Node 20 and 22.

**To activate:** copy `ci.yml` into `.github/workflows/`:

```bash
cp .github/ci/ci.yml .github/workflows/ci.yml
```

The file is kept outside `.github/workflows/` because the repository's
automation credential (GitHub App) cannot create workflow files without the
`workflows` permission. Any credential with workflow scope can activate it.
Until then, run the same steps locally:

```bash
bash scripts/build-all.sh
bash scripts/test-all.sh
```
