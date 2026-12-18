{
  modules.nixos.cli.opencode =
    { pkgs, ... }:
    {
      environment.systemPackages = [ pkgs.opencode ];

      custom.persist.user.directories = [ ".local/share/opencode" ];
    };
}
