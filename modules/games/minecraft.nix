{ inputs, ... }: {
  modules.nixos.data.minecraft = _: {
    custom.persist.user.directories = [
      ".local/share/FreesmLauncher"
    ];
  };

  modules.nixos.games.minecraft = { pkgs, ... }: {
    nixpkgs.overlays = [ inputs.freesmlauncher.overlays.default ];

    environment.systemPackages = [
      pkgs.freesmlauncher
    ];
  };
}
