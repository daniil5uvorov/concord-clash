# Set up your own VPS

Open **Services → Concord Clash → Set up your VPS** from Overview or the second step of the setup wizard. Install a core first. The wizard uses the bundle already installed on the router. It sets up a separate Concord service on your server and builds a matching router profile.

![VPS setup with a test address](server.png)

## Before you start

- Use a server you administer. The installer accepts **Ubuntu Server 22.04, 24.04 or 26.04 LTS** and **Debian 12 or 13** on x86-64 or ARM64 with systemd. The tested combinations are in [Verification](verification.md#luci-v020).
- Have a reachable IPv4 address, an SSH port, and a login as root or a user with passwordless sudo. The server needs an Ed25519 SSH host key, outbound HTTPS to GitHub and at least 110 MiB free in `/opt`. On minimal images install missing tools with `sudo apt install python3 openssl iproute2 ca-certificates iptables`.
- On the router, **Install SSH tools** adds `openssh-client` and `openssh-keygen` if needed. This changes the default outgoing SSH client. The router's SSH server keeps its configuration. These packages are optional for users of subscriptions or YAML.
- Use LuCI over HTTPS on a trusted network. Keep the provider console open until you verify connectivity. Back up your current YAML and local list files before replacing the profile.

## Connect by IP or name

1. Enter the server IPv4 or hostname, SSH username and port. Leave **TLS name (SNI)** blank to use the hostname or, for IPv4, a name such as `203-0-113-10.sslip.io`. The client still connects to the address you entered. The VPS checks the name against its IPv4 DNS answer. The example uses a documentation address.
2. To use your domain instead, create one DNS A record pointing directly to the server IPv4. Disable CDN proxying for that record. Wait for the record to resolve and enter the name without a URL scheme. Use this option if the resolver blocks sslip.io or you prefer to avoid that third-party DNS service.
3. Make sure you can edit the provider firewall. The installer chooses random ports and sets up one UDP redirect for Hysteria 2. You control which ports accept incoming traffic.
4. Choose the initial protocol and devices. **Router only** provides a local proxy for testing. **Wi-Fi and wired devices** enables LAN IPv4 capture via TPROXY.
5. Press **Check SSH host**. In the provider console run `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Compare the complete SHA256 fingerprint. Stop on any mismatch.
6. For one-time access, copy the displayed command into the server console as the selected user. It authorizes a restricted temporary SSH key, expires after 15 minutes and removes the entry on use. With HTTPS LuCI, you can instead supply an SSH password or an unencrypted private key if your server accepts it. The SSH session uses the host key you checked. Credentials are staged in the router's private RAM directory for the operation.
7. Click **Install server**. Check the generated ports on the next screen. Allow the ports for your chosen protocols in the provider firewall and on the server. Keep SSH available. For Hysteria 2 see the instructions below.
8. Click **Connect**. Confirm profile replacement if prompted. The router requests `https://example.org/` through the selected node. Check **Log** for the selected route. Choose other nodes under **Proxy** in MetaCubeXD. The generated profile is in **YAML** and contains access secrets.

## Protocols and firewall

The installer checks for free ports on the VPS and picks a random, non-overlapping set on first setup. Use the actual numbers from your screen. Another server will have different ports. Only protocols with both an authenticated listener and a matching client in your bundle appear here.

[![Generated port list and Connect button](ports.png)](ports-mobile.png)

| Bundle | Additional listeners | Incoming traffic |
| --- | --- | --- |
| Popular | VLESS with REALITY and XHTTP, Hysteria 2, AnyTLS | TCP for VLESS and AnyTLS. One UDP range for Hysteria 2. |
| Extended | Shadowsocks, TUIC, Mieru | TCP and UDP for Shadowsocks, UDP for TUIC, TCP for Mieru. |
| Full | Trojan, VMess, Snell | A separate TCP port for each. |

Extended includes Popular. Full includes both. Other outbound protocols remain available through subscriptions and manual profiles. VLESS uses the local AnyTLS listener for its REALITY handshake. The TLS listeners use a self-signed certificate for the selected name. The router verifies its SHA-256 fingerprint. The VPS keeps the private keys. No public certificate authority or DNS API key is required.

### Hysteria 2 port hopping

Allow the entire displayed **32-port UDP range** in your provider panel. On the VPS the installer adds an IPv4 iptables NAT rule for local destinations. This redirects the other 31 ports to the first port, where Concord listens. Allow this first UDP port in the server input firewall after NAT. If filtering before NAT, allow the full range there too. No default firewall policies are changed.

The client YAML contains the first port in `port`, the inclusive range in `ports` and `hop-interval: "10-20"`. Concord randomly selects a destination port and waits a random 10–20 seconds between selections. A port can be selected again. See the [Concord socket implementation](https://github.com/concord-net/concord/blob/fcd534e14290150415c52bff02509ad330499105/crates/quic/src/socket.rs) and [Hysteria port hopping guide](https://v2.hysteria.network/docs/advanced/Port-Hopping/).

The service creates its redirect at startup and removes it on stop. If a firewall reload clears the NAT table, run `sudo systemctl restart concord-clash-server` and check `sudo iptables -t nat -S PREROUTING | grep concord-clash-hy2`. A VPS that cannot manage IPv4 NAT cannot run this setup.

## Recovery and maintenance

The installer checks the OS, ports, space, DNS and the SHA-256 digest of the server binary from the router's catalog. It runs Concord as a dedicated systemd dynamic user. The server stores its configuration and credentials under `/opt/concord-clash-server`. The unit is `concord-clash-server.service`. To inspect it, run `sudo systemctl status concord-clash-server`. Avoid publishing the configuration or logs.

If LuCI loses an operation reply, v0.2.1 checks the same job and retries reading its result without submitting the SSH installation again. Wait for a result before closing the page. A new SSH check invalidates the previous session.

A failed router startup or connection check restores the preceding profile. A successful replacement resets rules and network settings. **Restore previous profile** is available until the router reboots. Keep a separate backup for longer retention. The server can remain running even if the router fails to connect. Retry with the same bundle and TLS name to recover access. The service keeps its original ports and credentials. The wizard refuses to overwrite a different installation.

LuCI updates apply to the router only. Manage server updates separately. Plan certificate replacement before the 825-day certificate lifetime ends and update client pins when rotating certificates. Stopping the router does not stop the VPS service. To stop it explicitly on the VPS, run `sudo systemctl disable --now concord-clash-server.service`.
