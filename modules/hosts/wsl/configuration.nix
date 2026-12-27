{ self, ... }:
{
  nixosConfigurations = self.lib.mkNixos "wsl" {
    modules =
      with self.modules.nixos;
      with self.lib;
      [
        gui.fonts
        gui.zeditor

        (collect cli { })
        (collect system {
          exclude = [
            "boot"
            "impermanence"
            "ssh.server"
          ];
        })

        hardware.wsl

        # microsoft/wslg#1519
        { environment.shellAliases.opencode = "env DISPLAY= opencode"; }
      ];
  };
}
