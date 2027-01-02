{
  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";

    determinate-nix.url = "github:DeterminateSystems/nix-src/v3.24.5";

    disko = {
      url = "github:nix-community/disko";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    impermanence = {
      url = "github:nix-community/impermanence";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        home-manager.follows = "";
      };
    };

    nix-wrapper-modules = {
      url = "github:nix-community/nix-wrapper-modules";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    pollen = {
      url = "github:noctalia-dev/pollen";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nixcord = {
      url = "github:flameflag/nixcord";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        nix-darwin.follows = "";
        nixpkgs-ci.follows = "";
        treefmt-nix.follows = "";
      };
    };

    nix-shop = {
      url = "github:weegs710/nix-shop";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        nixpkgs-darwin.follows = "";
      };
    };

    nix-index-database = {
      url = "github:nix-community/nix-index-database";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nix-secrets = {
      url = "github:unnamed-systems/nix-secrets";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    freesmlauncher = {
      url = "github:FreesmTeam/FreesmLauncher";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nix-citizen = {
      url = "github:LovingMelody/nix-citizen";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    cordial = {
      url = "git+https://github.com/luohoa97/cordial";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    tuicr = {
      url = "github:agavra/tuicr";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nixos-wsl = {
      url = "github:nix-community/NixOS-WSL";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-compat.follows = "";
      };
    };
  };

  outputs =
    inputs@{ self, ... }:
    let
      lib = inputs.nixpkgs.lib;
      inherit (lib.fileset) fileFilter toList;
      importTree =
        path:
        path
        |> fileFilter (file: file.hasExt "nix" && !lib.hasPrefix "_" file.name)
        |> toList
        |> map (f: lib.toFunction (import f) { inherit inputs self lib; })
        |> lib.foldl' lib.recursiveUpdate { };
    in
    importTree ./modules;
}
