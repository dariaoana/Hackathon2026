# Cum lucram cu Git

## Branch-uri

```
main          ← doar cod stabil, gata de demo. NIMENI nu face push direct.
  └── develop ← integrarea: aici se aduna munca tuturor
        ├── feature/backend-...     (Daria)
        ├── feature/arduino-...     (Paul)
        ├── feature/algoritm-...    (Stefan)
        ├── feature/viziune-...     (Sebi)
        └── feature/interfata-...   (Ana)
```

| Branch | Porneste din | Merge in | Cine scrie pe el |
|---|---|---|---|
| `main` | - | - | doar prin Pull Request din `develop` sau `hotfix/*` |
| `develop` | `main` | `main` | doar prin Pull Request din `feature/*` |
| `feature/<zona>-<ce>` | `develop` | `develop` | o singura persoana |
| `hotfix/<ce>` | `main` | `main` **si** `develop` | dupa ora 38 (inghetarea functiilor) |

## Fluxul zilnic

```bash
# 1. Pornesti o functie noua, mereu din develop actualizat
git checkout develop
git pull
git checkout -b feature/backend-simulator

# 2. Lucrezi si faci commit-uri mici, des
git add <fisiere>
git commit -m "feat: simulator cu scenariul de gaz"

# 3. Trimiti pe GitHub
git push -u origin feature/backend-simulator

# 4. Pe GitHub: deschizi Pull Request  feature/... -> develop
#    Altcineva din echipa se uita si face merge.

# 5. Daca develop s-a schimbat intre timp, il aduci in branch-ul tau
git checkout feature/backend-simulator
git pull origin develop
```

## Mesajele de commit

Format: `<tip>: <ce face>` (scurt, la prezent)

| Tip | Cand |
|---|---|
| `feat:` | functie noua |
| `fix:` | reparare de bug |
| `test:` | teste |
| `docs:` | documentatie |
| `refactor:` | reorganizare fara schimbare de comportament |
| `chore:` | configurari, dependente, structura |

Exemple: `feat: citire serial cu verificare CRC-8`, `fix: reconectare USB dupa deconectare`

## Integrari si versiuni

- **Ora 16 (Integrarea 1):** PR `develop -> main`, apoi tag `v0.1-integrare1`
- **Ora 38 (Integrarea 2, inghetarea functiilor):** PR `develop -> main`, tag `v1.0-demo`
- Dupa ora 38: doar `hotfix/*`, fara functii noi.

```bash
git checkout main && git pull
git tag -a v0.1-integrare1 -m "Integrarea 1"
git push origin v0.1-integrare1
```

## Ce NU se pune niciodata pe GitHub

`.env`, chei (`*.key`, `*.pem`), baze de date (`*.db`), poze si fete (`fete/`, `poze/`).
Sunt deja in `.gitignore`. Inainte de commit verifica mereu cu `git status`.
Daca un secret a ajuns totusi pe GitHub: **schimba-l imediat** (stergerea commit-ului nu ajunge).
