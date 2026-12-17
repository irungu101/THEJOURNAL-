# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Reader authentication prototype

The reader account flow is demonstration-only. **Demo Reader Mode** stores a
version marker in `sessionStorage`; the fixed demo profile is reconstructed in
the frontend. Passwords and registration details are never persisted or sent
to a service. Login, registration, logout, and current-user operations are
typed behind `src/features/auth/authApi.ts`, which currently reports that no
backend is configured.

When Django REST Framework is connected, replace that API adapter with the
server's documented endpoints and secure cookie/CSRF handling. Do not persist
passwords or session tokens in browser storage. The backend must enforce
authentication, account permissions, article entitlements, and all protected
community actions; the `/account` route guard and demo state are only user
experience controls, not security boundaries.
