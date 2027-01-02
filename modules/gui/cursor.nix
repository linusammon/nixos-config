{ self, ... }:
{
  modules.nixos.gui.cursor = { pkgs, ... }: {
    environment.systemPackages = [ (self.theme.cursor.package pkgs) ];
  };
}
