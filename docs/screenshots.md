# Concord Clash in LuCI

Open **Services → Concord Clash**. These screenshots show the English UI on disposable OpenWrt guests. Switch to Russian using the language menu at the top. The displayed addresses and subscription are examples.

## First run

The universal package starts at step 1. A package with a bundled core opens step 2 directly.

| 1. Choose a bundle | 2. Connect a subscription |
| --- | --- |
| [![Core selection on a phone](wizard-mobile.png)](wizard.png) | [![Subscription and device selection on a phone](subscription-mobile.png)](subscription.png) |

Select a bundle that covers your subscription. The wizard detects the router architecture. Open **Storage and UPX** only if you want to override automatic compression. Paste a Clash HTTPS link, choose which devices to connect and click **Check and start**.

## Own server

Choose [Set up your VPS](server.md) on the subscription step or Overview. The screenshot uses a local test VM on an isolated network.

[![Server setup](server.png)](server-mobile.png)

After **Install server**, open the generated ports at your hosting provider. Select **Connect** for the first server or **Test and add** to verify HTTPS through the selected node. The figures below belong to the test guest. Select either screenshot to see its mobile layout.

[![Generated ports and first connection](ports.png)](ports-mobile.png)

## Servers and bridges

Under **Servers**, add named hosts or [subscription feeds](server.md#subscription-nodes), then choose the dialer and exit. [Use a saved bridge as the next dialer](server.md#servers-and-bridges) to build a longer route. Select the screenshot for the mobile layout.

[![Servers and bridges](servers.png)](servers-mobile.png)

[![Two subscriptions and a three-hop bridge through a private VPS in LuCI](subscription-bridges.png)](subscription-bridges-mobile.png)

## Overview and updates

Use **Check for updates** to preview a release. **Update all** runs the check and installs available updates in one action. The [test guest](verification.md#signed-install-and-updates) shows the available upgrade from 0.1.9 to 0.2.0. Its core is already up to date. [Installation and recovery](feed.md#first-run-and-updates).

[![Overview with a pending app update](updates.png)](updates-mobile.png)

## Desktop and phone screenshots

| Screen | Desktop | Phone |
| --- | --- | --- |
| Wizard · core | [Choose a bundle](wizard.png) | [Choose a bundle](wizard-mobile.png) |
| Wizard · connection | [Select devices](subscription.png) | [Select devices](subscription-mobile.png) |
| VPS setup | [IP and TLS name](server.png) | [IP and TLS name](server-mobile.png) |
| VPS ports | [Connect](ports.png) | [Connect](ports-mobile.png) |
| Overview | [Installed versions](overview.png) | [Installed versions](overview-mobile.png) |
| Updates | [Version preview](updates.png) | [Version preview](updates-mobile.png) |
| Servers | [Direct and bridged routes](servers.png) | [Direct and bridged routes](servers-mobile.png) |
| Lists | [Edit a domain list](routing-lists.png) | [Edit a domain list](routing-lists-mobile.png) |
| Settings | [Traffic, service and logging](settings.png) | [Traffic, service and logging](settings-mobile.png) |
| Subscription | [Replace a saved URL](profile.png) | [Replace a saved URL](profile-mobile.png) |
| YAML | [Edit the demo profile](yaml.png) | [Edit the demo profile](yaml-mobile.png) |
| Core | [Change the bundle](core.png) | [Change the bundle](core-mobile.png) |
| Log | [Matched domain rule](log.png) | [Matched domain rule](log-mobile.png) |

The examples use a browser viewport of 1280 or 390 pixels. The screenshots are cropped to the LuCI application area and show emulated mobile layouts. Do not share your own YAML editor or logs without removing private details.
