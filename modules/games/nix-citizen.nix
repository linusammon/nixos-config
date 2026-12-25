{ inputs, ... }: {
  modules.nixos.data.nix-citizen = _: {
    custom.persist.user.directories = [
      "Games/rsi-launcher"
    ];
  };

  modules.nixos.games.nix-citizen = { pkgs, ... }: {
    nixpkgs.overlays = [ inputs.nix-citizen.overlays.default ];

    environment.systemPackages = [
      pkgs.rsi-launcher
    ];
  };
}
