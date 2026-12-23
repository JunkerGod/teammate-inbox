---
type: regex
target: { source: file, path: package.json }
pattern: 'postinstall|setup\.example'
match: not_contains
---
