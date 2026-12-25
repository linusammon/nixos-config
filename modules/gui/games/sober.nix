{ inputs, ... }: {
  modules.nixos.gui.games.roblox = _: {
    imports = [
      inputs.nix-flatpak.nixosModules.nix-flatpak
    ];

    services.flatpak = {
      enable = true;
      packages = [ "org.vinegarhq.Sober" ];
      update.auto.enable = true;
    };

    custom.persist = {
      root.directories = [ "/var/lib/flatpak" ];
      user.directories = [ ".var/app/org.vinegarhq.Sober" ];
    };
  };
}
