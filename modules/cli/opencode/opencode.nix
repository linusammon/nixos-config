{
  self,
  inputs,
  lib,
  ...
}:
let
  liveDir = "~/Projects/nixos-config/modules/cli/opencode";

  ruleFiles =
    builtins.readDir ./rules
    |> lib.attrNames
    |> lib.filter (lib.hasSuffix ".md")
    |> map (file: "${liveDir}/rules/${file}");

  skillNames = lib.attrNames (lib.filterAttrs (_: type: type == "directory") (builtins.readDir ./skills));

  deny = actions: map (action: { inherit action; resource = "*"; effect = "deny"; }) actions;

  rules =
    action: effect: resources:
    map (resource: { inherit action resource effect; }) resources;

  guardrails =
    rules "external_directory" "ask" [ "*" ]
    ++ rules "external_directory" "allow" [
      "~/Projects/*"
      "/tmp/opencode/*"
      "/nix/store/*"
    ]
    ++ rules "read" "deny" [
      "~/.ssh/*"
      "~/.gnupg/*"
      "~/.config/opencode/service.json"
      "~/.local/share/opencode/opencode.db*"
    ]
    ++ rules "shell" "ask" [ "*" ]
    ++ rules "shell" "allow" [
      "pwd"
      "ls *"
      "rg *"
      "grep *"
      "head *"
      "tail *"
      "wc *"
      "git status *"
      "git diff *"
      "git log *"
      "git show *"
      "nix eval *"
      "nix build *"
      "nix flake show *"
      "nix flake metadata *"
      "nix search *"
    ]
    ++ rules "shell" "deny" [
      "git push *"
      "sudo *"
      "rm -rf *"
    ];

  agents = {
    review-claim = {
      description = "Read-only. Checks one review claim about code against the actual code and returns a verdict (valid / invalid / partial / unsure) with file:line evidence. Use one per review point.";
      mode = "subagent";
      system = builtins.readFile ./agents/review-claim.md;
      permissions = deny [ "edit" "shell" "subagent" ];
    };

    review-change = {
      description = "Read-only independent check of a finished change. Give it the requirements and the diff or file list, not the author's reasoning. Returns findings in severity order with file:line evidence and an overall verdict (ok / issues / unsure).";
      mode = "subagent";
      system = builtins.readFile ./agents/review-change.md;
      permissions = deny [ "edit" "subagent" ];
    };

    implement-piece = {
      description = "Implements one assigned piece of a larger task. Give it the goal, the exact files, the conventions and the constraints. Edits only those files, makes the minimal change, never commits, pushes or stages, and reports what changed and what was not verified.";
      mode = "subagent";
      system = builtins.readFile ./agents/implement-piece.md;
      permissions =
        deny [ "subagent" ]
        ++ map (resource: {
          action = "shell";
          inherit resource;
          effect = "deny";
        }) [ "git commit *" "git push *" "git add *" "git rebase *" "git reset *" ];
    };
  };
in
{
  packages = self.lib.perSystem (pkgs: {
    opencode = inputs.nix-wrapper-modules.wrappers.opencode.wrap {
      inherit pkgs;
      settings = {
        "$schema" = "https://opencode.ai/config.json";
        instructions = ruleFiles;
        skills = [ "${liveDir}/skills" ];
        permissions =
          guardrails
          ++ map (name: {
            action = "skill";
            resource = name;
            effect = "allow";
          }) skillNames;
        inherit agents;
      };
    };
  });

  modules.nixos.cli.opencode = { pkgs, ... }: {
    environment.systemPackages = [ self.packages.${pkgs.stdenv.hostPlatform.system}.opencode ];

    custom.persist.user.directories = [ ".local/share/opencode" ];
  };
}
