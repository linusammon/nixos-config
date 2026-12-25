{ inputs, ... }: {
  modules.nixos.data.cordial = _: {
    custom.persist.user.directories = [
      ".local/share/cordial"
    ];
  };

  modules.nixos.games.cordial = { pkgs, ... }: {
    environment.systemPackages = [
      inputs.cordial.packages.${pkgs.stdenv.hostPlatform.system}.default
    ];
  };
}
