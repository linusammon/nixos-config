{
  modules.nixos.system.settings =
    {
      config,
      args,
      lib,
      ...
    }:
    {
      networking = { inherit (args) hostName; };

      system.stateVersion = config.system.nixos.release;

      documentation.nixos.enable = false;

      nix = {
        channel.enable = false;
        settings = {
          experimental-features = [
            "flakes"
            "nix-command"
            "pipe-operators"
          ];

          trusted-users = lib.mkForce [ "root" ];

          substituters = [ "https://devenv.cachix.org" ];
          trusted-public-keys = [ "devenv.cachix.org-1:w1cLUi8dv3hnoSPGAuibQv+f9TZLr6cv/Hm9XgU50cw=" ];
        };
      };
    };
}
