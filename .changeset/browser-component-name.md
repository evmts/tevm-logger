---
"@tevm/logger": patch
---

Browser logs now include the component name on root and child records. Browser loggers reject missing or empty levels just as Node.js does. Pass `level: 'info'` explicitly if you relied on the previous browser default.
