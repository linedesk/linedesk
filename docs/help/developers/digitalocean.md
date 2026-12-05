---
title: DigitalOcean
description: Create a DigitalOcean Droplet that installs Linedesk by itself on first boot, then get the address and setup code over SSH.
topic: dev-install
order: 3
updated: 2026-12-05
---

The Droplet installs Linedesk by itself on its first boot. About 15 minutes later, you read the address and the setup code over SSH.

## Create the Droplet

1. In the DigitalOcean control panel, click **Create › Droplets**.
2. Under **Choose a datacenter region**, pick the region closest to your callers.
3. Under **Choose an image**, pick **Ubuntu** (22.04 or newer).
4. Under **Choose a Droplet Plan**, pick **Basic**, **Regular** CPU, and 2 vCPUs with 4 GB ($24/mo, recommended) or 2 GB ($18/mo, minimum).
5. Under **Authentication**, add your **SSH Key**.
6. Under **Additional Options**, turn on **Startup scripts** (in older layouts: **Advanced Options › Add Initialization scripts**). Paste this into the box:

   ```sh
   #!/bin/sh
   curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sh
   ```

   <!-- screenshot: Create Droplet page, the startup script box with the two lines, red box around the box -->

7. Click **Create Droplet**. Copy its public IPv4 address when it shows.

The script runs as root on the first boot. User data cannot be changed after the Droplet is created.

## Get the address and setup code

About 15 minutes after the Droplet starts, run on your computer:

```sh
ssh root@<droplet IP> cat /root/linedesk-setup.txt
```

The file shows the address (`https://<ip-with-dashes>.sslip.io` without a domain) and the setup code. Open the address and enter the code. Continue with [First admin and next steps](first-admin.md).

If the file is not there yet, the install is still running. Follow it with:

```sh
ssh root@<droplet IP> tail -f /var/log/cloud-init-output.log
```

## Firewall

A new Droplet has no firewall in front of it, so the ports are open. If you add a DigitalOcean Cloud Firewall (**Networking › Firewalls**), allow SSH (22/tcp) and the [ports](requirements.md#ports) as inbound rules. To take SIP only from your carrier, see [Firewall and alerts](firewall.md).

## Use your own domain

Point the domain's DNS A record at the Droplet's IP, then run the install again with the domain. See [Domain and HTTPS](domain-and-https.md).

## Good to know

- DigitalOcean blocks outgoing SMTP ports on many accounts, so email through an SMTP service may not get out. Resend sends over HTTPS and works there. See [Email](email.md).

## Related

- [Install with one command](install.md)
- [First admin and next steps](first-admin.md)
- [Firewall and alerts](firewall.md)
- [Other providers](other-providers.md)
