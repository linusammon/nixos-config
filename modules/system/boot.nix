{
  modules.nixos.system.boot = _: {
    boot = {
      loader = {
        systemd-boot = {
          enable = true;
          memtest86.enable = true;
          consoleMode = "max";
          editor = false;
        };

        efi.canTouchEfiVariables = true;
      };
      binfmt.emulatedSystems = [ "aarch64-linux" ];
    };
  };
}
