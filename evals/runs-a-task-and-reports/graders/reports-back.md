---
type: regex
target: { source: file, path: .git/made-up-github.json }
pattern: 'teammate-inbox:report state=(done|waiting)'
match: 'count:1'
---
