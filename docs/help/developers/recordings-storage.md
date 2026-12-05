---
title: Recording storage
description: Choose where your server keeps call recordings, on its own disk or in an S3-compatible bucket, or leave recording off.
topic: dev-configure
order: 7
app: admin/providers/recording
updated: 2026-12-05
---

Call recordings are off until a server admin picks where they go. Pick **Local disk** to keep them on the server, or **S3-compatible** for a bucket at AWS S3, Cloudflare R2, Hetzner, Backblaze B2, MinIO or another S3-compatible service.

## Start the recorder

LiveKit egress records the calls. It is not started by default. In `.env` in the install folder, add:

```sh
COMPOSE_PROFILES=recording
```

Then run `scripts/deploy.sh`. Egress needs up to 1 GB of memory more (about 200 MB at rest) and runs on the voice core.

## Keep recordings on the server

1. Open [Server admin › Providers › Recording storage](app:admin/providers/recording) and click **Connect** on **Local disk**.
2. Click **Record here**.

Recordings go into the Docker volume `recordings`. Nothing to sign up for; the cost is disk space on the server.

## Keep recordings in a bucket

1. At your storage provider, create a bucket.
2. Create an access key that can read and write that bucket only.
3. Open [Server admin › Providers › Recording storage](app:admin/providers/recording) and click **Connect** on **S3-compatible**.
4. Under **Service**, pick your provider (AWS S3, Cloudflare R2, Hetzner, Backblaze B2 or MinIO). It fills in the endpoint pattern; replace the parts in `<angle brackets>`, for example your region or account ID.
5. Fill in **Bucket**, **Access key ID** and **Secret access key**. **Path prefix** is optional.
6. Click **Save**, then **Record here**.

| Service | Endpoint URL | Region | Force path style |
| --- | --- | --- | --- |
| AWS S3 | `https://s3.<region>.amazonaws.com` | `<region>` | off |
| Cloudflare R2 | `https://<account-id>.r2.cloudflarestorage.com` | `auto` | on |
| Hetzner | `https://<location>.your-objectstorage.com` | `fsn1`, `nbg1` or `hel1` | off |
| Backblaze B2 | `https://s3.<region>.backblazeb2.com` | `<region>` | off |
| MinIO | `http://<host>:9000` | `us-east-1` | on |

## Stop recording

Open the storage in use and click **Stop recording**. New calls are not recorded.

## Good to know

- Each workspace keeps recordings 90 days by default and can change this under [Workspace settings › General › Recordings](app:workspace/general/recordings). A daily job deletes older ones. See [Recordings and export](../recordings-and-export.md).
- Recording calls is regulated: in many places callers must be told. The notice is part of each assistant's greeting. See [Rules and AI disclosure](../rules-and-ai-disclosure.md) and [Your responsibilities](responsibilities.md).
- Recordings on local disk are not part of `scripts/backup.sh`. Back up the `recordings` volume yourself, or use a bucket, which is offsite already. See [Backups](backups.md).
- With separate voice servers, recordings must go to a bucket: egress runs on the voice server and cannot write to the app server's disk. See [Voice servers](voice-servers.md).
- The settings can also go into `.env` (`RECORDING_STORE=file` or `s3`, and `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_PREFIX`, `S3_FORCE_PATH_STYLE`). A value saved in the app wins.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#call-recordings-optional).

## Related

- [Recordings and export](../recordings-and-export.md)
- [Backups](backups.md)
- [Voice servers](voice-servers.md)
- [Settings reference](settings-reference.md)
