{
  modules.nixos.hardware.disk = _: {
    boot.initrd.availableKernelModules = [
      "nvme"
      "sd_mod"
    ];
  };
}
