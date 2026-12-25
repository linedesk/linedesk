---
title: Backups
description: Back up a self-hosted Linedesk database every night to an S3-compatible bucket, check that it restores, and restore it when you need to.
topic: dev-run
order: 2
updated: 2026-12-24
---

`scripts/backup.sh` makes an off-site backup of the database: a `pg_dump`, checked with `pg_restore --list`, uploaded to an S3-compatible bucket (Cloudflare R2, Amazon S3, Backblaze B2 and others). Run it every night. Backups older than 30 days are deleted from the bucket.

## Set up the nightly backup

1. Create a bucket and an access key for that bucket only.
2. Optional, recommended: make an encryption key with [age](https://age-encryption.org) on your computer, not on the server. Keep `backup-key.txt` safe and off the server.

   ```sh
   age-keygen -o backup-key.txt
   ```

   It prints the public key (`age1…`). With it, neither the server nor anyone holding the bucket key can read a backup. Without the private key, nobody can restore one. The server needs `age` installed (`apt install age`).
3. On the server, create `backup.env` next to `.env` in the install folder:

   ```sh
   BACKUP_S3_ENDPOINT=<bucket endpoint URL>
   BACKUP_S3_BUCKET=<bucket name>
   BACKUP_S3_ACCESS_KEY_ID=<key id>
   BACKUP_S3_SECRET_ACCESS_KEY=<secret>
   BACKUP_S3_REGION=auto
   BACKUP_S3_PREFIX=linedesk/
   BACKUP_AGE_RECIPIENT=<age1… public key>
   BACKUP_KEEP_DAYS=30
   ```

   `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX`, `BACKUP_AGE_RECIPIENT` and `BACKUP_KEEP_DAYS` are optional. Set `BACKUP_S3_REGION` to the bucket region for AWS S3 (e.g. `eu-west-1`); omitted or empty keeps `auto` for R2.
4. Make it readable by its owner only. The script refuses to run otherwise.

   ```sh
   chmod 600 backup.env
   ```

5. Run a backup once: `scripts/backup.sh`.
6. Run it every night. The simplest way is `sudo ops/server/setup.sh --alert-to you@example.com`: it adds the nightly backup (09:00 UTC), a daily check that the newest backup is under 26 hours old, and a weekly restore test. See [Firewall and alerts](firewall.md). Or add a systemd timer yourself (replace the user and folder with yours):

   ```ini
   # /etc/systemd/system/linedesk-backup.service
   [Service]
   Type=oneshot
   User=<user that owns the install>
   WorkingDirectory=/opt/linedesk
   ExecStart=/opt/linedesk/scripts/backup.sh

   # /etc/systemd/system/linedesk-backup.timer
   [Timer]
   OnCalendar=*-*-* 09:00:00 UTC
   Persistent=true
   [Install]
   WantedBy=timers.target
   ```

   Then: `sudo systemctl enable --now linedesk-backup.timer`.

`scripts/backup.sh --list` lists the backups in the bucket.

> **Warning:** Keep the bucket settings in `backup.env`, never in `.env`. The API container reads all of `.env`, and the bucket key can delete every backup.

## Check that a backup restores

```sh
scripts/restore-backup.sh
```

It downloads the newest backup, restores it into a throwaway Postgres and prints its row counts next to the live ones. The running stack is not touched. For an encrypted backup, bring the private key for this check only, then delete it:

```sh
BACKUP_AGE_IDENTITY=backup-key.txt scripts/restore-backup.sh
shred -u backup-key.txt
```

## Restore

A restore replaces the current data. Calls cannot be answered while it runs.

1. Download a backup from the bucket. Decrypt an encrypted one on your computer:

   ```sh
   age -d -i backup-key.txt -o linedesk.dump linedesk-<time>.dump.age
   ```

2. Copy `linedesk.dump` to the install folder on the server.
3. Restore it into a fresh database, then start a fresh Electric:

   ```sh
   docker compose stop api electric
   docker compose exec -T postgres psql -U linedesk -d postgres \
     -c "select pg_drop_replication_slot(slot_name) from pg_replication_slots" \
     -c "drop database linedesk" -c "create database linedesk"
   docker compose exec -T postgres pg_restore -U linedesk -d linedesk < linedesk.dump
   docker compose up -d --force-recreate electric api
   ```

## Recordings

The nightly backup holds the database only. Recordings in a bucket (Recording storage set to S3) are off-site already. Recordings on local disk are not in the backup. Copy them by hand:

```sh
docker compose run --rm --no-deps -T --entrypoint tar api czf - -C /recordings . > recordings.tgz
```

Restore them with:

```sh
docker compose --profile recording run --rm --no-deps -T --user 1001:0 --entrypoint tar livekit-egress xzf - -C /recordings < recordings.tgz
```

## Lose minutes, not a day: WAL archiving

The nightly backup can lose everything since its last run. WAL archiving also ships every database change to the same bucket within about 2 minutes, and restores to the latest moment or to a moment you pick (just before a mistake).

1. Set up the nightly backup above first.
2. In `.env`, append `:docker-compose.wal.yml` to `COMPOSE_FILE`, then run `scripts/deploy.sh --no-build`. Postgres is recreated at a moment without calls.
3. Run `sudo ops/server/setup.sh`. It turns on the upload every minute and a base backup every night at 03:00 UTC.
4. Run `scripts/wal-base-backup.sh` once, so there is a base backup today.

Restore with `scripts/wal-restore.sh` (latest moment) or `scripts/wal-restore.sh '2026-11-14 09:41:00+00'` (a moment in UTC). It asks first. Encrypted backups need `BACKUP_AGE_IDENTITY=<path to key>` in front. Details: [backups-wal.md](https://github.com/linedesk/linedesk/blob/main/docs/backups-wal.md).

## Good to know

- One key can read and delete all backups. Protect the bucket with a retention lock (for example an R2 bucket lock) for at least as long as backups are kept.
- `SECRETS_KEY` in `.env` encrypts the provider keys in the database. Keep a copy of `.env` somewhere safe: without the same `SECRETS_KEY`, a restored database cannot read its provider keys.
- More detail: [self-hosting.md, Backups](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#backups).

## Related

- [Update](update.md)
- [Firewall and alerts](firewall.md)
- [Troubleshooting](troubleshooting.md)
