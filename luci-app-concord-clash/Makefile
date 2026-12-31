# Derived from SSClash © 2024-2026 ZeroChaos. GPL-2.0.
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-concord-clash
PKG_VERSION:=0.4.1
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only MIT BSD-3-Clause ISC
include $(INCLUDE_DIR)/package.mk

define Package/$(PKG_NAME)
	SECTION:=luci
	CATEGORY:=LuCI
	SUBMENU:=3. Applications
	TITLE:=Concord Clash with MetaCubeXD
	DEPENDS:=+luci-base +rpcd-mod-file +curl +ca-bundle +ip-full +kmod-nft-tproxy +jsonfilter +usign
	PKGARCH:=all
endef

define Build/Prepare
endef
define Build/Compile
endef
define Package/$(PKG_NAME)/install
	$(INSTALL_DIR) $(1)
	$(CP) ./rootfs/* $(1)/
	chmod 0700 $(1)/opt/concord-clash
endef

define Package/$(PKG_NAME)/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] || {
	rm -f /tmp/luci-indexcache*
	rm -rf /tmp/luci-modulecache
	/etc/init.d/rpcd reload
	[ -s /opt/concord-clash/profile.yaml ] || /etc/init.d/concord-clash disable
}
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
