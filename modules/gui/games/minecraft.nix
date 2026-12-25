{ inputs, ... }: {
  modules.nixos.gui.games.minecraft = { pkgs, ... }: {
    nixpkgs.overlays = [ inputs.freesmlauncher.overlays.default ];

    environment.systemPackages = [
      pkgs.freesmlauncher
    ];

    custom.persist.user.directories = [
      ".local/share/FreesmLauncher"
    ];
  };
}
