# Glossary format

Adapted from `GLOSSARY-FORMAT.md` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT).

One glossary file per repo (see `SKILL.md` for where it lives).

## Entry

```markdown
**Order**: A customer's confirmed request to buy one or more products. Becomes an **Invoice** once shipped.
_Avoid_: purchase, transaction
```

## Rules

- **Bold term.** The term being defined is in bold (`**Term**`), followed by a colon.
- **One–two sentence definition.** Say what it is, not how it is built. Define it by what it means to the people who use the word.
- **`_Avoid_:` list.** Synonyms the project has decided not to use, comma-separated, on the line after the definition.
- **Other glossary terms in bold.** When a definition mentions another term that has its own entry, write it in bold so readers can follow the link between concepts.
- **Only project-specific terms.** Words with a special meaning in this project. Do not define general programming concepts (timeout, cache, controller) even when the project uses them heavily.
- **Optional subheading groups.** Group entries under a subheading (`## Billing`) once the list is long enough to need it; start flat.
- **No implementation detail.** No class names, file paths, table names or function names. If a term is only meaningful as a piece of code, it does not belong here.

## Bad vs good

- Bad: `**Order**: the rows in the orders table, loaded by OrderService.` (implementation detail)
- Good: `**Order**: A customer's confirmed request to buy one or more products.`
