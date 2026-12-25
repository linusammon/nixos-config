{
  self,
  inputs,
  lib,
  ...
}:
let
  starshipPkg =
    pkgs:
    inputs.nix-wrapper-modules.wrappers.starship.wrap {
      inherit pkgs;
      settings = {
        add_newline = false;
        format = "$directory$character";
        right_format = "$all";
        command_timeout = 5000;
        line_break.disabled = true;

        git_branch.format = "[$branch(:$remote_branch) ]($style)";
        package.disabled = true;
        nix_shell = {
          symbol = "❄ ";
          format = "via [$symbol$name](bold blue) ";
        };
      };
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    starship = starshipPkg pkgs;
  });

  modules.nixos.cli.starship =
    { pkgs, ... }:
    let
      pkg = starshipPkg pkgs;
    in
    {
      environment.systemPackages = [ pkg ];

      programs.fish.promptInit = ''
        if test "$TERM" != dumb
          ${lib.getExe pkg} init fish | source
        end
      '';
    };
}
