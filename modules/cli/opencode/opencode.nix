{
  self,
  inputs,
  lib,
  ...
}:
let
  opencodePkg =
    pkgs:
    let
      sources = files: lib.fileset.toSource {
        root = ./src;
        fileset = lib.fileset.unions files;
      };
      plugin = sources [
        (lib.fileset.difference ./src/sandbox (lib.fileset.unions [
          ./src/sandbox/launch.ts
          ./src/sandbox/acp.ts
          ./src/sandbox/opencode.d.ts
          ./src/sandbox/acp-permission-prompt.patch
          ./src/sandbox/sandbox-core.patch
        ]))
        ./src/shared
      ];
      env = {
        OPENCODE_SANDBOX_BWRAP = "${pkgs.bubblewrap}/bin/bwrap";
        # A repository laid out at the top of a clone would otherwise be read by the host.
        GIT_CONFIG_COUNT = "1";
        GIT_CONFIG_KEY_0 = "safe.bareRepository";
        GIT_CONFIG_VALUE_0 = "explicit";
      };
      wrapped = import ./_wrapped.nix { inherit inputs lib pkgs env plugin; };
    in
    import ./src/_package.nix {
      inherit inputs lib pkgs env wrapped;
      src = sources [ ./src/cli.ts ./src/review ./src/sandbox ./src/shared ];
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    opencode = opencodePkg pkgs;
  });

  modules.nixos.cli.opencode = { config, pkgs, ... }: {
    environment.systemPackages = [ (opencodePkg pkgs) ];

    custom.persist.user.directories = [
      ".local/share/opencode"
      ".local/share/opencode-sandbox"
    ];

    networking.nftables.tables.nixbld-loopback = {
      family = "inet";
      content = ''
        chain output {
          type filter hook output priority filter; policy accept;
          oifname "lo" meta skgid ${toString config.ids.gids.nixbld} meta l4proto { tcp, udp } th dport 53 accept
          oifname "lo" meta skgid ${toString config.ids.gids.nixbld} reject
          meta skgid ${toString config.ids.gids.nixbld} fib daddr type local reject
          meta skgid ${toString config.ids.gids.nixbld} ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.0.2.0/24, 192.88.99.0/24, 192.168.0.0/16, 198.18.0.0/15, 198.51.100.0/24, 203.0.113.0/24, 224.0.0.0/3 } reject
          meta skgid ${toString config.ids.gids.nixbld} ip6 daddr { ::/96, ::ffff:0:0:0/96, 64:ff9b::/96, 64:ff9b:1::/48, 100::/64, 2001::/32, 2001:2::/48, 2001:10::/28, 2001:20::/28, 2001:db8::/32, 2002::/16, fc00::/7, fe80::/10, fec0::/10, ff00::/8 } reject
        }
      '';
    };

    systemd.services.nix-daemon = {
      requires = [ "nftables.service" ];
      after = [ "nftables.service" ];
      # Builders inherit both. No network namespace covers AF_VSOCK, and io_uring would create such sockets unfiltered.
      serviceConfig = {
        RestrictAddressFamilies = "~AF_VSOCK";
        SystemCallFilter = [ "~io_uring_setup:ENOSYS" ];
      };
    };
  };
}
