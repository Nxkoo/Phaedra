# State and backups

Phaedra stores its local usage counters, request reservations, and provider cooldowns in SQLite. The default database is `state/usage.sqlite`. The database is not an upstream billing or quota authority.

## Backup and restore

1. Stop the gateway and its managed provider processes.
2. Back up `gateway.json`, the entire `state/` directory, and the necessary environment variables to a private location.
3. Restore the files to the intended working directory before restarting. Keep credentials and the state directory out of version control.
4. Run the gateway with the same provider IDs to retain their accumulated usage counters.

On Unix, restrict permissions to the owning user. On Windows, store the files in a private directory with appropriate filesystem permissions. Credential files are not encrypted.

## JSON ledger import

A compatible version-1 JSON ledger can be imported transactionally on initial database creation. Set `legacyStateFile` to its path or use `PHAEDRA_STATE` with a .json filename to map it to a sibling .sqlite database. The original JSON remains unchanged. The gateway also checks for `usage.json` next to the default SQLite ledger.

Corrupted state fails closed. Do not delete a ledger to reset usage counters, run concurrent processes against the same database, or assume a new installation changes upstream quota limits.

See the [configuration reference](CONFIGURATION.md) and [security guidance](../SECURITY.md).
