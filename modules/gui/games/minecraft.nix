{ inputs, ... }: {
  modules.nixos.gui.games.minecraft = { pkgs, ... }: {
    environment.systemPackages = [
      inputs.freesmlauncher.packages.${pkgs.stdenv.hostPlatform.system}.freesmlauncher
    ];

    custom.persist.user.directories = [
      ".local/share/FreesmLauncher"
    ];
  };
}
