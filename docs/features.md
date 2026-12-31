# Concord Clash features

Concord Clash runs on OpenWrt 24.10 and 25.12 with fw4. [Browse the wizard and all eight tabs](screenshots.md).

| Area | Concord Clash implementation |
| --- | --- |
| Service and dashboard | Start, stop, automatic startup, health and architecture, bundled MetaCubeXD with a per-router secret, on-demand updates for the app and core. |
| Your own VPS | [Set up Ubuntu Server or Debian](server.md), check the SSH host key, generate random ports and a Hysteria 2 hopping range, select the initial protocol, test the connection and restore a previous profile. |
| Servers and bridges | [Add multiple named servers](server.md#servers-and-bridges), combine them with [live nodes from multiple subscriptions](server.md#subscription-nodes), connect any pair with Concord `dialer-proxy`, extend a saved path, and use direct or bridged routes in lists and the default rule. |
| Configuration | Subscription or Ace YAML editor. Save and restart, compatible live reload, chunked writes, validation and fallback to the previous profile on startup failure. |
| Local lists | Create, edit, rename, delete, order, disable and route domain or IPv4 text files. Import TXT. The editor manages ordinary file providers under `./lst/`. Multi-rule mappings stay in YAML. |
| Existing profiles | The form migrates v0.1.4 inline cc-* lists on save. Third-party inline and remote providers retain their original format. Supply referenced local files when copying a profile between routers. |
| Transport | TPROXY, TUN, mixed, MTU, automatic LAN or explicit device selection, exclusion list with optional WAN discovery, IPv4 route and fw4 repair. Concord ignores Mihomo stack selection. |
| Fake-IP | LAN interception, custom range and resolvers, blacklist, whitelist or rule mode, optional capture limited to fake addresses and extra IPv4 networks. No persistent dnsmasq edits. |
| IP exceptions | The extra file is `lst/fakeip-whitelist-ipcidr.txt`. Local non-DIRECT IP lists can join the capture set on save. Source and destination rules can also be expressed directly in YAML. In restricted capture mode, real destinations outside the set bypass the engine. |
| Providers | Browser-editable interval, optional device headers, RAM by default or persistent standard cache folders. Provider downloads and node selection are handled by Concord. |
| Logs | Controller traffic stream with filters and bounded rotation in RAM. Turning off recording sets `log-level: silent` and stops the collector. It preserves earlier entries. Service diagnostics are separate. |
| Updating | Overview offers separate app and core updates, an optional preview, and Update all. The core picker uses the newest verified catalog saved locally. Automatic release builds do not upgrade running routers. Tight flash can use RAM for rollback. See [update behavior](feed.md#updating-from-the-app). |

## Migrating a profile

Keep a backup of the original YAML and local rule files. Install the matching bundle, import the YAML through the editor, and check its controller and port settings. The wizard manages those fields. Recreate local domain and IPv4 lists in **Lists** or supply the corresponding text files under `/opt/concord-clash/lst/`. Review the routes and fallback before enabling LAN capture. The default router-only mode lets you check the dashboard first.

The desktop and mobile layouts expose the same settings. The language choice is local to the browser. App updates preserve the profile, saved lists and core selection. A core update retains its bundle and UPX format.

## Limits

- The router requires fw4. The optional Linux VPS uses iptables for Hysteria 2 port hopping. The firewall does not unpack remote MRS databases, regenerate lists from arbitrary remote providers on a cron schedule, or implement an independent pre-routing interpreter for every source policy. Use normal capture for those policies and let Concord evaluate them.
- The service owns the controller and inbound ports. The profile does not select another external dashboard, install Mihomo binaries, or change the router's global DNS settings. The LuCI view supports English and Russian. Third-party core messages and user content retain their original language.
- Router-side DNS interception is limited to the selected client interfaces. Devices using a VPN, encrypted DNS, or their own IPv6 path can behave differently. Keep local administration access while testing.
