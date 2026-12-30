# Porting SSClash 4.7.1 to Concord

The source baseline is [4ee3075](https://github.com/zerolabnet/SSClash/tree/4ee3075). The supported platform is OpenWrt 24.10 or 25.12 with fw4. This table describes v0.1.8.

| Area | Concord Clash implementation |
| --- | --- |
| Service and dashboard | Start, stop, automatic startup, health and architecture, bundled MetaCubeXD with a per-router secret, optional release check. |
| Configuration | Subscription or Ace YAML editor. Save and restart, compatible live reload, chunked writes, validation and fallback to the previous profile on startup failure. |
| Local lists | Create, edit, rename, delete, order, disable and route domain or IPv4 text files. Import TXT. The editor manages ordinary file providers under `./lst/`. Multi-rule mappings stay in YAML. |
| Existing profiles | The form migrates v0.1.4 inline cc-* lists on save. Third-party inline and remote providers retain their original format. Supply referenced local files when copying a profile between routers. |
| Transport | TPROXY, TUN, mixed, MTU, automatic LAN or explicit device selection, exclusion list with optional WAN discovery, IPv4 route and fw4 repair. Concord ignores Mihomo stack selection. |
| Fake-IP | LAN interception, custom range and resolvers, blacklist, whitelist or rule mode, optional capture limited to fake addresses and extra IPv4 networks. No persistent dnsmasq edits. |
| IP exceptions | The extra file is `lst/fakeip-whitelist-ipcidr.txt`. Local non-DIRECT IP lists can join the capture set on save. Source and destination rules can also be expressed directly in YAML. In restricted capture mode, real destinations outside the set bypass the engine. |
| Providers | Browser-editable interval, optional device headers, RAM by default or persistent standard cache folders. Provider downloads and node selection are handled by Concord. |
| Logs | Controller traffic stream with filters and bounded rotation in RAM. Turning off recording sets `log-level: silent` and stops the collector. It preserves earlier entries. Service diagnostics are separate. |
| Updating | The core picker uses the signed package's pinned catalog. GitHub builds and publishes the three bundles. The app release check is on demand. |

## Differences and limits

- There is no legacy firewall3/iptables implementation. The firewall does not unpack remote MRS databases, regenerate lists from arbitrary remote providers on a cron schedule, or implement an independent pre-routing interpreter for every source policy. Use normal capture for those policies and let Concord evaluate them.
- The service owns the controller and inbound ports. The profile does not select another external dashboard, install Mihomo binaries, or change the router's global DNS settings. The LuCI view supports English and Russian. Third-party core messages and user content retain their original language.
- Router-side DNS interception is limited to the selected client interfaces. Devices using a VPN, encrypted DNS, or their own IPv6 path can behave differently. Keep local administration access while testing.
