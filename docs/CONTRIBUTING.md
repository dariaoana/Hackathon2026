# Cum lucrăm cu Git

## Branch-uri

```
main          ← doar cod stabil, gata de demo. NIMENI nu face push direct.
  └── develop ← integrarea: aici se adună munca tuturor
        ├── feature/backend-...     (Daria)
        ├── feature/arduino-...     (Paul)
        ├── feature/algoritm-...    (Ștefan)
        ├── feature/viziune-...     (Sebi)
        └── feature/interfata-...   (Ana)
```

| Branch | Pornește din | Merge în | Cine scrie pe el |
|---|---|---|---|
| `main` | - | - | doar prin Pull Request din `develop` sau `hotfix/*` |
| `develop` | `main` | `main` | doar prin Pull Request din `feature/*` |
| `feature/<zona>-<ce>` | `develop` | `develop` | o singură persoană |
| `hotfix/<ce>` | `main` | `main` **și** `develop` | după ora 38 (înghețarea funcțiilor) |

## Fluxul zilnic

```bash
# 1. Pornești o funcție nouă, mereu din develop actualizat
git checkout develop
git pull
git checkout -b feature/backend-simulator

# 2. Lucrezi și faci commit-uri mici, des
git add <fisiere>
git commit -m "feat: simulator cu scenariul de gaz"

# 3. Trimiți pe GitHub
git push -u origin feature/backend-simulator

# 4. Pe GitHub: deschizi Pull Request  feature/... -> develop
#    Altcineva din echipă se uită și face merge.

# 5. Dacă develop s-a schimbat între timp, îl aduci în branch-ul tău
git checkout feature/backend-simulator
git pull origin develop
```

## Mesajele de commit

Format: `<tip>: <ce face>` (scurt, la prezent)

| Tip | Când |
|---|---|
| `feat:` | funcție nouă |
| `fix:` | reparare de bug |
| `test:` | teste |
| `docs:` | documentație |
| `refactor:` | reorganizare fără schimbare de comportament |
| `chore:` | configurări, dependențe, structură |

Exemple: `feat: citire serial cu verificare CRC-8`, `fix: reconectare USB dupa deconectare`

## Integrări și versiuni

- **Ora 16 (Integrarea 1):** PR `develop -> main`, apoi tag `v0.1-integrare1`
- **Ora 38 (Integrarea 2, înghețarea funcțiilor):** PR `develop -> main`, tag `v1.0-demo`
- După ora 38: doar `hotfix/*`, fără funcții noi.

```bash
git checkout main && git pull
git tag -a v0.1-integrare1 -m "Integrarea 1"
git push origin v0.1-integrare1
```

## Ce NU se pune niciodată pe GitHub

`.env`, chei (`*.key`, `*.pem`), baze de date (`*.db`), poze și fețe (`fete/`, `poze/`).
Sunt deja în `.gitignore`. Înainte de commit verifică mereu cu `git status`.
Dacă un secret a ajuns totuși pe GitHub: **schimbă-l imediat** (ștergerea commit-ului nu ajunge).
