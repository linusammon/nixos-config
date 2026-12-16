{ pkgs, ... }:
{
  imports = [ ../rust/devenv.nix ];

  languages.rust.targets = [ "wasm32-unknown-unknown" ];

  packages = with pkgs; [
    binaryen
    trunk
    wasm-bindgen-cli
    wasm-pack
  ];
}
