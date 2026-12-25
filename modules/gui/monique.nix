{ inputs, ... }:
{
  modules.nixos.gui.monique = { pkgs, ... }: {
    imports = [ inputs.monique.nixosModules.default ];

    nixpkgs.overlays = [ inputs.monique.overlays.default ];

    programs.monique = {
      enable = true;
      package = pkgs.monique;
    };

    custom.persist.user.directories = [ ".config/monique" ];
  };
}
