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
    ++ rules "shell" "allow" [ "*" ]
    ++ rules "shell" "deny" [
      "git push *"
      "git -C * push *"
      "git -c * push *"
      "git --* push *"
      "sudo *"
      "rm -rf *"
      "rm -fr *"
      "rm -r *"
      "rm -R *"
      "rm --recursive *"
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
  commands = {
    commit = {
      description = "Propose commit message(s) for the current changes";
      template = "Load the `commit` skill and propose commit message(s) for the current changes. Follow the git rules: check `git status` and `git diff --staged` first, propose only, do not stage or commit. $ARGUMENTS";
    };

    review = {
      description = "Review code changes and report findings";
      template = "Load the `review` skill and review the target given in: $ARGUMENTS. If no target was given, review all uncommitted changes: `git diff`, `git diff --cached`, and untracked files from `git status --short`. If there are no uncommitted changes either, do not review anything: say the tree is clean and ask which target to review, offering the last commit, a file or directory, or a branch. Read the full files, not only the diff. Read-only: report findings and edit nothing.";
    };
  };

  opencodePkg =
    pkgs:
    inputs.nix-wrapper-modules.wrappers.opencode.wrap {
      inherit pkgs;
      # Drop once anomalyco/opencode#68373 (stream ACP turns started by slash commands) is released.
      package = pkgs.opencode.overrideAttrs (old: {
        patches = (old.patches or [ ]) ++ [
          (pkgs.fetchpatch {
            name = "acp-command-streaming.patch";
            url = "https://github.com/anomalyco/opencode/commit/3e8b75ce9b01f84b2f1de80dcc4539c3aec28567.patch";
            hash = "sha256-+siWJzBaSnI+O4YFbei6iSib+WMDR79Py4NEtXUxdJg=";
            includes = [ "packages/cli/src/*" ];
          })
        ];
      });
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
        inherit agents commands;
      };
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    opencode = opencodePkg pkgs;
  });

  modules.nixos.cli.opencode = { pkgs, ... }: {
    environment.systemPackages = [ (opencodePkg pkgs) ];

    custom.persist.user.directories = [ ".local/share/opencode" ];
  };
}
