# Security

This package carries a charity's API token and its records, so a weakness here matters. Please tell us privately
first.

## Reporting

Use **Security > Report a vulnerability** on this repository (GitHub's private reporting). Do not open a public issue
or pull request for it. The same route works for a weakness in the API itself at `api.goodeggs.net`.

Say what you found, how to reproduce it, and what it lets someone read or do. You will get a reply within three
working days. Please give us time to fix it before you write about it.

## What counts

- The client sending a token anywhere but the address it was given.
- The client leaking a token or a record into an error message, a log or a URL.
- Anything that lets a pull request or a fork publish this package.
- In the API: reading a charity's records without a valid token for that charity, or outside the token's permissions.

## Please do not

- Test against `api.goodeggs.net` with data that is not yours, or with load.
- Send real personal data in a report.
