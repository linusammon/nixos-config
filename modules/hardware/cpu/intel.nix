{
  modules.nixos.hardware.cpu.intel = _: {
    boot.kernelModules = [ "kvm-intel" ];
  };
}
