# Run only in an empty, disposable Windows sandbox, without a Roblox session.
param([string]$Source = 'C:\Rayro\StudioView.cs')
$ErrorActionPreference = 'Stop'
$sourceCode = Get-Content -LiteralPath $Source -Raw -Encoding UTF8
$sourceCode += @'

public static class PanelCheck {
    static void Check(bool good, string name) {
        if (!good) throw new Exception(name);
    }
    public static void Run() {
        var ids = new HashSet<int> { Process.GetCurrentProcess().Id };
        using (var pane = new Form()) using (var other = new Form()) {
            pane.Text = "Rayro";
            pane.Show();
            pane.Activate();
            Application.DoEvents();
            Check(StudioView.PanelMask(ids, 6) == 0, "blank");
            for (int i = 1; i <= 6; i++) {
                pane.Text = "Rayro · Masque " + i + " / 6";
                Application.DoEvents();
                Check(StudioView.PanelMask(ids, 6) == i, "mask");
                Check(StudioView.PanelMask(ids, 5) == 0, "size");
                Check(StudioView.PanelMask(new HashSet<int>(), 6) == 0, "process");
            }
            other.Text = "Rayro · Masque 2 / 6";
            other.Show();
            other.Activate();
            Application.DoEvents();
            Check(StudioView.PanelMask(ids, 6) == 0, "ambiguous");
            other.Hide();
            pane.Activate();
            Application.DoEvents();
            Check(StudioView.PanelMask(ids, 6) == 6, "hidden");
            pane.Text = "Rayro · Masque 6 / 6 - untrusted";
            Application.DoEvents();
            Check(StudioView.PanelMask(ids, 6) == 0, "exact match");
        }
    }
}
'@
Add-Type -TypeDefinition $sourceCode -ReferencedAssemblies 'System.dll','System.Net.Http.dll','System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Core.dll'
[PanelCheck]::Run()
Write-Output 'StudioView panel tests passed'
