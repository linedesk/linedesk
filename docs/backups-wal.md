# WAL archiving: restores that lose minutes, not a day

The nightly `pg_dump` (`scripts/backup.sh`, [self-hosting.md](self-hosting.md#backups)) loses everything since 09:00 UTC when it is needed. WAL archiving keeps Postgres's write-ahead log as well: every change, shipped to the backup bucket within about two minutes. A restore takes the newest base backup and replays the log to the latest moment, or to a chosen moment (just before a mistake). The nightly dumps stay as a second, independent way back.

## How it works

| Part | What | Where |
| --- | --- | --- |
| Postgres | `archive_mode=on`; each finished WAL segment, gzipped, into the volume `walarchive`; `archive_timeout` closes a segment at most a minute after a change (`LINEDESK_WAL_ARCHIVE_TIMEOUT`, seconds, default 60) | `docker-compose.wal.yml` |
| Upload | every minute: moves the segments to `<BACKUP_S3_PREFIX>wal/` in the backup bucket (rclone, deleted locally once uploaded and its checksum matches); fails, and alerts, when a segment waits over 15 minutes or Postgres reports failed archiving (`pg_stat_archiver`), and sends one email when it is fine again; skips a turn while Postgres is down (a deploy) or a restore runs | `scripts/wal-archive.sh`, `linedesk-wal-archive.timer` |
| Base backup | every night 03:00 UTC: `pg_basebackup` (tar, gzip), checked, to `<prefix>base/`; deletes base backups older than `BACKUP_WAL_KEEP_DAYS` (7) and WAL one day older | `scripts/wal-base-backup.sh`, `linedesk-wal-base.timer` |
| Restore | the last WAL closed and uploaded first, then the newest base backup before the moment and WAL replayed up to it (in a container with the stack's own archive settings, so the new timeline is archived), the stack started again and a fresh base backup made; refuses a "latest" restore that stops short of the newest segment of its timeline (a gap), and on any failure puts the data from before back and starts the stack; that data stays in a private directory in `/var/tmp` | `scripts/wal-restore.sh ['2026-11-14 09:41:00+00']` |

Postgres stays on its internal network with no keys and no internet: only the host (as the stack's user) holds the bucket key, in `backup.env` as for the dumps. Same bucket, key and region (`BACKUP_S3_REGION`, default `auto`), under its own prefix, so nothing new to create or rotate. The bucket holds the WAL of one database only: its system identifier is noted next to the WAL (`wal/SYSTEM_IDENTIFIER`), and another database with the same prefix (a new install, staging pointed at production's bucket) is refused.

## Security

- WAL is every change, nearly as it happens: sign-in sessions, OAuth tokens of connected calendars and email codes pass through it, as they do through the nightly dumps. With `BACKUP_AGE_RECIPIENT` set (the age public key, as for the dumps), every segment is encrypted on the host before it leaves (`wal/*.gz.age`) and so is every base backup (`base/base-*.tar.gz.age`); only the private key, kept off the server, reads them. Segments wait encrypted in the timer's state directory (`/var/lib/linedesk-wal/spool`) until they are in the bucket, so a failed upload loses nothing. Postgres itself never sees the key. Without it, anyone with the bucket key can read them, so that key stays in `backup.env` (mode 600) on the server only.
- A restore of encrypted backups needs the private key: `BACKUP_AGE_IDENTITY=/path/to/key.txt scripts/wal-restore.sh …` (bring it to the server only for the restore, then delete it there). Without it the restore refuses before it stops anything. A bucket that holds plain segments from before encryption was turned on and encrypted ones after it restores as one archive.
- The same key can delete the backups. Recommended: an R2 bucket lock (retention rule) on the backup bucket for at least as long as the scripts keep things (7 days for `base/`, 8 for `wal/`, 30 for the dumps), so a leaked key cannot wipe them. Production's backup bucket has it, and WAL archiving is on there (decided 2026-11-15).

## Numbers

- Data lost in a restore: up to about 2 minutes (`archive_timeout` 60 s plus the upload every minute). An idle database writes nothing, so nothing is lost there.
- Restore time: a few minutes for today's database (download, unpack, replay). Calls cannot be answered meanwhile.
- Cost: a segment that a minute's activity closes is 16 MB in Postgres but mostly empty, about 20 to 100 kB gzipped. A busy day is at most 1,440 segments, so about 150 MB a day and about 1 GB for 7 days. That is well inside R2's free 10 GB, and at most about 45,000 uploads a month against the free 1 million.
- Load: one gzip per segment in Postgres, one rclone run a minute on the host (a second of CPU), one base backup a night.

## Turn it on

1. `backup.env` set up and the nightly backup working ([self-hosting.md](self-hosting.md#backups)).
2. `.env`: append `:docker-compose.wal.yml` to `COMPOSE_FILE`, then `scripts/deploy.sh --no-build`. Postgres is recreated with the new settings at a moment without calls (the deploy waits for one).
3. `sudo ops/server/setup.sh` (it enables both timers once it sees the file in `COMPOSE_FILE`).
4. `scripts/wal-base-backup.sh` once, so there is a base backup today; its last line names the upload in `base/`. (`scripts/backup.sh --list` shows only the nightly dumps, not `base/` and `wal/`.)

Encrypted backups: set `BACKUP_AGE_RECIPIENT` in `backup.env` (Security, above); the next run of each timer encrypts. The host needs `age` (`apt install age`).

## Tested

A drill on a test server, with a throwaway Postgres 17 (the stack's image) and an S3 stand-in (`rclone serve s3`). 100 rows went in before the base backup, 100 after it, then a timestamp T1, then 100 more:

- a restore to the latest moment had all 300 rows, and the new timeline's history reached the bucket;
- after deleting every row, a restore to T1 had exactly 200 (Postgres: "recovery stopping before commit … 12:13:58");
- a second restore to the latest moment right after kept the 200 (it follows the newest timeline, not the abandoned one);
- with a segment of the current timeline removed from the bucket, a restore to the latest moment refused ("the replay stopped at segment 13 of timeline 4, but the archive goes to 16") and put the data back (500 rows before and after);
- archiving went on after each restore.

Encrypted (2026-11-27, the same kind of drill on the devbox with `BACKUP_AGE_RECIPIENT` set): base backup and every segment reached the bucket only as `.age` files starting with the age header, none in plain text, and the spool was empty after each run; a restore without `BACKUP_AGE_IDENTITY` refused before stopping anything; a restore to T1 with the key had exactly the rows of T1 (400 of 500) and uploaded its new timeline and base backup encrypted; with the recipient taken out again, segments went up plain, and a restore to the latest moment from the mixed archive (encrypted base and segments, plain ones after) had all 500 rows.

## Not (yet)

- A second bucket or account for backups (today one key can delete dumps and WAL).
- A standby server (a restore still takes minutes, not seconds).
