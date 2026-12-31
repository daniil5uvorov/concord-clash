# Set up your own VPS

Open **Services → Concord Clash → Set up your VPS** from Overview or the second step of the setup wizard. Install a core first. The wizard uses the bundle already installed on the router. It sets up a separate Concord service on your server and builds a matching router profile.

![VPS setup with a test address](server.png)

## Before you start

- Use a server you administer. The installer accepts **Ubuntu Server 22.04, 24.04 or 26.04 LTS** and **Debian 12 or 13** on x86-64 or ARM64 with systemd. The tested combinations are in [Verification](verification.md#luci-v020).
- Have a reachable IPv4 address, an SSH port, and a login as root or a user with passwordless sudo. The server needs an Ed25519 SSH host key, outbound HTTPS to GitHub and at least 110 MiB free in `/opt`. On minimal images install missing tools with `sudo apt install python3 openssl iproute2 ca-certificates iptables`.
- On the router, **Install SSH tools** adds `openssh-client` and `openssh-keygen` if needed. This changes the default outgoing SSH client. The router's SSH server keeps its configuration. These packages are optional for users of subscriptions or YAML.
- Use LuCI over HTTPS on a trusted network. Keep the provider console open until you verify connectivity. Back up your current YAML and local list files before replacing the profile.

## Connect by IP or name

1. Give the server a unique name, such as **Germany**. An empty name defaults to the address. Enter the server IPv4 or hostname, SSH username and port. Leave **TLS name (SNI)** blank to use the hostname or, for IPv4, a name such as `203-0-113-10.sslip.io`. The client still connects to the address you entered. The VPS checks the name against its IPv4 DNS answer. The example uses a documentation address.
2. To use your domain instead, create one DNS A record pointing directly to the server IPv4. Disable CDN proxying for that record. Wait for the record to resolve and enter the name without a URL scheme. Use this option if the resolver blocks sslip.io or you prefer to avoid that third-party DNS service.
3. Make sure you can edit the provider firewall. The installer chooses random ports and sets up one UDP redirect for Hysteria 2. You control which ports accept incoming traffic.
4. Choose the protocol to test. On first setup, also choose the devices. **Router only** provides a local proxy for testing. **Wi-Fi and wired devices** enables LAN IPv4 capture via TPROXY.
5. Press **Check SSH host**. In the provider console run `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Compare the complete SHA256 fingerprint. Stop on any mismatch.
6. For one-time access, copy the displayed command into the server console as the selected user. It authorizes a restricted temporary SSH key, expires after 15 minutes and removes the entry on use. With HTTPS LuCI, you can instead supply an SSH password or an unencrypted private key if your server accepts it. The SSH session uses the host key you checked. Credentials are staged in the router's private RAM directory for the operation.
7. Click **Install server**. Check the generated ports on the next screen. Allow the ports for your chosen protocols in the provider firewall and on the server. Keep SSH available. For Hysteria 2 see the instructions below.
8. Click **Connect** for a new profile or **Test and add** to append to an existing one. The router requests `https://example.org/` through the selected node. The generated profile is visible in **YAML** and contains access secrets.

## Servers and bridges

Open **Servers → Add VPS** and repeat the wizard for each host. Adding a host keeps existing rules, lists, subscriptions and device settings. Older wizard profiles keep their original `VPS-*` names. To refresh credentials, enter the same name and address with the original bundle and TLS name. Confirm the refresh to update the server and the routes that use it as an exit.

[![Multiple servers, bridges and default route](servers.png)](servers-mobile.png)

1. Under **Bridges**, choose a server and protocol for **Server or bridge (dialer)**. The router contacts this server first.
2. Select **Exit server** and its protocol. Check the preview. The destination sees the exit server's address.
3. Click **Test and add bridge**. The router briefly restarts Concord and tests HTTPS through that exact route. Direct nodes remain available alongside the bridge.
4. For the other direction, select the same pair, press **Swap servers** and save again. To extend a route, choose an existing bridge as the dialer and select another exit. The wizard excludes addresses already on the path. Long inventories have a search field.

| Desired path | Dialer | Exit |
| --- | --- | --- |
| Router → Germany | Select Germany directly in Lists or the default route | Germany |
| Router → Moscow → Germany | Moscow | Germany |
| Router → Germany → Moscow | Germany | Moscow |
| Router → Moscow → Germany → Finland | Moscow → Germany | Finland |

**Use both paths at once.** In rule mode, choose the direct Germany node under **Default route** and click **Apply route**. This changes the final `MATCH` rule. In **Lists**, add a domain list, choose **Moscow → Germany** as its target and save. Earlier rules retain priority. To switch interactively in MetaCubeXD, route a list or unmatched traffic to the selector group. The wizard uses **Proxy** for its own profiles and creates a separate **VPS routes** group with a unique name in a custom or subscription profile.

**What runs where.** A static exit gets a separate outbound in `proxies`. A subscription exit uses a provider with a `dialer-proxy` override. The dialer points to the preceding node, a pinned provider member or a saved bridge. Creating a bridge needs no SSH session, port forwarding or new listener on either host. Each server must allow connections from the preceding hop, and each protocol must carry the next hop's transport. A successful HTTPS test checks a TCP request. Test UDP separately if needed.

**Limits.** Choose individual subscription nodes, direct nodes in `proxies` or saved bridges as dialers. Static realm nodes and preconfigured manual dialer chains are outside the picker. The server count has no fixed application limit. Router memory, profile size and protocol support still matter. Route names may use up to 800 UTF-8 bytes. Keep the `# cc-vps` comment when editing YAML. It links the managed names to the profile.

**Remove** deletes a server or bridge from the router profile only. Change any rules, dependent bridges or groups that reference it first. To remove a long chain, start with the last route. The VPS service continues to run.

## Subscription nodes

[![Two subscription nodes with their distinct server addresses in LuCI](subscription-bridges.png)](subscription-bridges-mobile.png)

1. Start Concord with your existing profile. Open **Servers**. The first subscription from the wizard appears automatically. To keep several feeds, open **Add a subscription**, enter a unique name and an HTTPS Clash subscription URL, then click **Check and add**. The current rules, local lists and VPS hosts stay in place.
2. Select a member at either end of a bridge. For example, choose **Home · Moscow** and **Travel · Berlin** from different providers. A named VPS works in either position. To add a third hop, use the saved bridge as the dialer.
3. Click **Test and add bridge**. Select the new path in **Lists** or **Default route**. A subscription added in Servers also has its own selector group. To change a secondary feed URL, edit its entry in `proxy-providers` in YAML.
4. **Reload node list** reads Concord's current inventory. It does not force the provider to download a new subscription. Use the provider refresh in MetaCubeXD or wait for the configured interval.

**Inline nodes.** Under `proxy-providers`, an entry with `type: inline` stores its nodes in the YAML `payload`. Save the profile, start Concord and open **Servers**. Choose an inline node as the dialer or exit, including when the other hop is a VPS, a file or HTTP subscription, or another inline provider. No cache file is needed for inline nodes. The exit shares the original payload through a YAML anchor. Edit the original list to change addresses or credentials.

Concord exposes inline nodes in `/proxies`, indexed by effective name. Use unique names or give each provider an `override.additional-prefix` to avoid collisions. The picker matches the provider and effective node name, including prefix and suffix. It skips ambiguous addresses and custom `proxy-name` rewrite rules. A node filtered out by the core cannot be selected.

**One host, multiple protocols.** A VLESS node and a Hysteria 2 node at the same address are two ways to reach one server. They cannot form a bridge. LuCI compares the server address across subscriptions and local nodes, including every hop of an existing chain. Ports, node names and protocols do not distinguish servers. The picker compares IPs only with IPs and names only with names. It recognizes equivalent IPv6 spellings, ignores DNS case and a trailing dot, and performs no DNS lookups. For example, `192.0.2.1` and `192-0-2-1.sslip.io` remain separate. Different aliases can still lead to the same machine. Check that the selected hops are really distinct.

![One address with two protocols](one-address.png)

The **Servers** page reads the local provider cache in your authenticated LuCI session to match live names with addresses. These files can contain credentials. Use LuCI over HTTPS on a trusted network. The picker reads Clash YAML or JSON files up to 4 MiB directly under `providers/` and `proxy_providers/`. Inline providers use the active proxy catalog and the profile payload. Unsupported formats, ambiguous names and missing addresses are excluded. Check that the controller has loaded the feed. A saved route that starts repeating an address is flagged when you reload the list. Existing YAML and running rules stay in place until you change them.

Names match exactly within each provider, including emoji and punctuation. The generated labels replace commas and slashes with full-width characters for use in rules. Concord loads a subscription exit from the existing provider cache, with a dialer override. Several exits from one feed can share that cache and the same dialer. An update that keeps the node name can change its address, port and credentials without recreating the bridge.

A successful refresh that removes or renames a member leaves its selector empty. The selector uses `empty-fallback: REJECT` to prevent a direct connection. Choose a replacement by creating a new bridge and updating the rules that used the old one. A failed download can leave the last valid cache in use. Only use protocols supported by the installed bundle. Each distinct dialer and exit feed combination takes additional memory.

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

If LuCI loses an operation reply, the app checks the same job and retries reading its result without submitting the SSH installation again. Wait for a result before closing the page. A new SSH check invalidates the previous session.

A failed router startup or connection check restores the preceding profile. **Overview → Restore previous profile** restores the profile saved before the last successful server or route change until the router reboots. Keep a separate backup for longer retention. The server can remain running even if the router fails to connect. Retry with the same bundle and TLS name to recover access. The service keeps its original ports and credentials. The wizard refuses to overwrite a different installation.

LuCI updates apply to the router only. Manage server updates separately. Plan certificate replacement before the 825-day certificate lifetime ends and update client pins when rotating certificates. Stopping the router does not stop the VPS service. To stop it explicitly on the VPS, run `sudo systemctl disable --now concord-clash-server.service`.
