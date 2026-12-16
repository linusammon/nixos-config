{
  modules.nixos.hardware.cpu = _: {
    boot.kernelModules = [ "kvm-intel" ];
  };
}
