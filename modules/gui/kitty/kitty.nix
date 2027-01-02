{ self, inputs, ... }:
let
  kittyPkg =
    pkgs:
    inputs.nix-wrapper-modules.wrappers.kitty.wrap {
      inherit pkgs;
      settings = import ./_settings.nix { inherit (self.theme) colors; };
      keybindings = import ./_keybindings.nix;
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    kitty = kittyPkg pkgs;
  });

  modules.nixos.gui.kitty =
    { pkgs, ... }:
    let
      pkg = kittyPkg pkgs;
    in
    {
      environment.systemPackages = [ pkg ];
    };
}
