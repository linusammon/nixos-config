let
  paneNav = {
    "ctrl-h" = "workspace::ActivatePaneLeft";
    "ctrl-j" = "workspace::ActivatePaneDown";
    "ctrl-k" = "workspace::ActivatePaneUp";
    "ctrl-l" = "workspace::ActivatePaneRight";
  };

  resize = {
    "alt-h" = "vim::ResizePaneLeft";
    "alt-l" = "vim::ResizePaneRight";
    "alt-j" = "vim::ResizePaneDown";
    "alt-k" = "vim::ResizePaneUp";
  };

  rightDockResize = {
    "alt-h" = [
      "workspace::IncreaseActiveDockSize"
      { px = 0; }
    ];
    "alt-l" = [
      "workspace::DecreaseActiveDockSize"
      { px = 0; }
    ];
  };

  leader = {
    "space b" = "tab_switcher::Toggle";
    "space e" = "project_panel::ToggleFocus";
    "space t" = "workspace::NewCenterTerminal";
    "space g" = "git_panel::ToggleFocus";
    "space d" = "diagnostics::Deploy";
    "space p" = "projects::OpenRecent";
    "space i" = "agent::ToggleFocus";
    "space I" = "multi_workspace::ToggleWorkspaceSidebar";
    "space n" = "agent::NewThread";

    "space w v" = "pane::SplitVertical";
    "space w s" = "pane::SplitHorizontal";
    "space w t" = [
      "action::Sequence"
      [
        [
          "pane::SplitHorizontal"
          { mode = "EmptyPane"; }
        ]
        "workspace::NewCenterTerminal"
      ]
    ];
    "space w T" = [
      "action::Sequence"
      [
        [
          "pane::SplitVertical"
          { mode = "EmptyPane"; }
        ]
        "workspace::NewCenterTerminal"
      ]
    ];
    "space w n" = "workspace::NewFileSplitHorizontal";
    "space w w" = "workspace::ActivateNextPane";
    "space w H" = "workspace::MovePaneLeft";
    "space w J" = "workspace::MovePaneDown";
    "space w K" = "workspace::MovePaneUp";
    "space w L" = "workspace::MovePaneRight";
    "space w x" = "workspace::SwapPaneAdjacent";
    "space w z" = "workspace::ToggleZoom";
    "space w o" = "workspace::CloseInactiveTabsAndPanes";
  };
in
[
  {
    context = "Workspace";
    bindings = paneNav // resize;
  }
  {
    context = "!Editor && !Terminal";
    bindings = leader;
  }
  {
    context = "Editor && VimControl && !VimWaiting && !menu";
    bindings = paneNav // resize // leader // {
      "space W" = "workspace::Save";
    };
  }
  {
    context = "Editor && mode == full";
    bindings."ctrl-." = "pane::CloseActiveItem";
  }
  {
    context = "CommitEditor > Editor";
    bindings = paneNav;
  }
  {
    context = "ProjectPanel && not_editing";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "project_panel::CollapseSelectedEntry";
      "l" = "project_panel::ExpandSelectedEntry";
      "a" = "project_panel::NewFile";
      "A" = "project_panel::NewDirectory";
      "r" = "project_panel::Rename";
      "d" = "project_panel::Delete";
      "y" = "project_panel::Copy";
      "x" = "project_panel::Cut";
      "p" = "project_panel::Paste";
      "/" = "project_panel::NewSearchInDirectory";
      "ctrl-." = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "GitPanel && ChangesList && !GitBranchSelector && !GitRepositorySelector";
    bindings = paneNav // {
      "j" = "git_panel::NextEntry";
      "k" = "git_panel::PreviousEntry";
      "h" = "git_panel::CollapseSelectedEntry";
      "l" = "git_panel::ExpandSelectedEntry";
      "enter" = "menu::Confirm";
      "s" = "git::ToggleStaged";
      "a" = "git::StageAll";
      "A" = "git::UnstageAll";
      "c" = "git_panel::FocusEditor";
      "d" = [
        "git::RestoreFile"
        { skip_prompt = false; }
      ];
      "f" = "git::Fetch";
      "p" = "git::Pull";
      "P" = "git::Push";
      "ctrl-." = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "ThreadsSidebar && not_searching";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "menu::SelectParent";
      "l" = "menu::SelectChild";
      "enter" = "menu::Confirm";
      "n" = "agents_sidebar::NewThreadInGroup";
      "/" = "agents_sidebar::FocusSidebarFilter";
      "g" = "agents_sidebar::ToggleThreadHistory";
      "r" = "agent::RenameSelectedThread";
      "x" = "agent::ArchiveSelectedThread";
      "d" = "agent::RemoveSelectedThread";
      "ctrl-h" = "multi_workspace::FocusWorkspaceSidebar";
      "ctrl-." = "multi_workspace::ToggleWorkspaceSidebar";
    };
  }
  {
    context = "AcpThread || ThreadHistory || ThreadsArchiveView";
    bindings = rightDockResize // {
      "ctrl-." = "workspace::ToggleRightDock";
    };
  }
  {
    context = "AcpThread && !Editor";
    bindings = {
      "j" = "agent::ScrollOutputLineDown";
      "k" = "agent::ScrollOutputLineUp";
      "ctrl-d" = "agent::ScrollOutputPageDown";
      "ctrl-u" = "agent::ScrollOutputPageUp";
      "g g" = "agent::ScrollOutputToTop";
      "shift-g" = "agent::ScrollOutputToBottom";
    };
  }
  {
    context = "AcpThread > Editor";
    bindings = paneNav // rightDockResize // {
      "ctrl-." = "workspace::ToggleRightDock";
      "ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
    };
  }
  {
    context = "AcpThread > Editor && vim_mode == helix_normal";
    bindings = {
      "escape" = "editor::Cancel";
      "space m" = "agent::CycleModeSelector";
      "space M" = "agent::ToggleModelSelector";
      "shift-j" = "agent::ScrollOutputLineDown";
      "shift-k" = "agent::ScrollOutputLineUp";
      "shift-g" = "agent::ScrollOutputToBottom";
    };
  }
  {
    context = "AgentPanel";
    bindings = paneNav // {
      "ctrl-o" = "agents_sidebar::ToggleThreadSwitcher";
      "ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
      "ctrl-." = "workspace::ToggleRightDock";
    };
  }
  {
    context = "Terminal";
    bindings = paneNav // {
      "ctrl-shift-j" = "terminal::ScrollLineDown";
      "ctrl-shift-k" = "terminal::ScrollLineUp";
      "ctrl-shift-d" = "terminal::ScrollPageDown";
      "ctrl-shift-u" = "terminal::ScrollPageUp";
      "ctrl-shift-g" = "terminal::ScrollToBottom";
      "ctrl-shift-space" = "terminal::ToggleViMode";
      "ctrl-." = "workspace::ToggleBottomDock";
    };
  }
]
