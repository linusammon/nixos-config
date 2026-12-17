{
  modules.nixos.cli.denv =
    { pkgs, lib, args, ... }:
    let
      repo = "/home/${args.user}/Projects/nixos-config";
      denv = pkgs.writeShellApplication {
        name = "denv";
        runtimeInputs = with pkgs; [
          coreutils
          devenv
          direnv
        ];
        text = lib.replaceStrings
          [ "@ENVS_DIR@" "@CONFIG_URL@" ]
          [ "${repo}/devenv" "github:linusammon/nixos-config" ]
          (builtins.readFile ./denv.sh);
      };
    in
    {
      environment.systemPackages = [
        pkgs.devenv
        denv
      ];

      programs.direnv = {
        enable = true;
        silent = true;
        nix-direnv.enable = true;
        settings.whitelist.prefix = [ "/home/${args.user}/Projects" ];
      };

      custom.persist.user.directories = [ ".local/share/direnv" ];
    };
}
