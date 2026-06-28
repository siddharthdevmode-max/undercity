# Undercity — Testing Guide

## Overview

There are three layers of testing:

| Layer             | Command                    | Purpose                    |
| :---------------- | :------------------------- | :------------------------- |
| Unit tests        | `npm run test`             | Pure logic, no DB/Redis    |
| Integration tests | `npm run test:integration` | Live DB + Redis via Docker |
| Manual terminal   | See below                  | Curl-based API smoke tests |

---

## Prerequisites

The Docker stack must be running before integration tests:

```bash
bash scripts/dev-start.sh
```
