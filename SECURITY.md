# Security

This service reads charities' records, so a weakness here matters. Please tell us privately first.

## Reporting

Use **Security > Report a vulnerability** on this repository (GitHub's private reporting). Do not open a public issue
or pull request for it.

Say what you found, how to reproduce it, and what it lets someone read or do. You will get a reply within three
working days. Please give us time to fix it before you write about it.

## What counts

- Reading a charity's records without a valid token for that charity, or outside the token's scopes.
- Reading anything the API promises to leave out: notes, case summaries, files, dates of birth, gender, ethnicity, DBS
  details, erased people.
- Getting past the rate limits, the billing hold, or row-level security.
- Anything that lets a pull request or a fork reach the deploy identity or production.

## Please do not

- Test against `api.goodeggs.net` with data that is not yours, or with load. `pnpm test:int` runs the whole service
  locally against a stand-in for the platform's app.
- Send real personal data in a report.
