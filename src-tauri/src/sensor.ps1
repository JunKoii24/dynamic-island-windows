$ErrorActionPreference = 'SilentlyContinue'
$cs = @'
using System;
using System.Management;

public static class IslandWmi {
    static ManagementEventWatcher _kbd;
    static ManagementEventWatcher _bri;

    public static void Start() {
        try {
            var scope = new ManagementScope(@"\\.\root\WMI");
            _kbd = new ManagementEventWatcher(scope, new EventQuery("SELECT * FROM HID_EVENT20"));
            _kbd.EventArrived += delegate(object s, EventArrivedEventArgs e) {
                try {
                    byte[] b = e.NewEvent["EventDetail"] as byte[];
                    if (b != null && b.Length >= 3 && b[0] == 1 && b[1] == 5) {
                        Console.Out.WriteLine("KBL:" + b[2]);
                        Console.Out.Flush();
                    }
                } catch {}
            };
            _kbd.Start();
            Console.Out.WriteLine("KBD_OK");
            Console.Out.Flush();
        } catch {}

        try {
            var scope2 = new ManagementScope(@"\\.\root\WMI");
            _bri = new ManagementEventWatcher(scope2, new EventQuery("SELECT * FROM WmiMonitorBrightnessEvent"));
            _bri.EventArrived += delegate(object s, EventArrivedEventArgs e) {
                try {
                    object lv = e.NewEvent["Brightness"];
                    if (lv != null) {
                        Console.Out.WriteLine("BRI:" + lv.ToString());
                        Console.Out.Flush();
                    }
                } catch {}
            };
            _bri.Start();
            Console.Out.WriteLine("BRI_OK");
            Console.Out.Flush();
        } catch {}
    }

    public static void Stop() {
        try { if (_kbd != null) { _kbd.Stop(); _kbd.Dispose(); } } catch {}
        try { if (_bri != null) { _bri.Stop(); _bri.Dispose(); } } catch {}
    }
}
'@
Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Management
[IslandWmi]::Start()
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

$parentPid = if ($args.Count -ge 1) { [int]$args[0] } else { 0 }
$lastBt = @{}
$firstRun = $true
while ($true) {
    if ($parentPid -gt 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
    try {
        $cur = @{}
        $devs = Get-PnpDevice -Class Bluetooth -Status OK -ErrorAction SilentlyContinue | Where-Object {
            $_.InstanceId -match '^BTHENUM\\DEV_' -or $_.InstanceId -match '^BTHLE\\DEV_'
        }
        foreach ($d in $devs) {
            $conn = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{83DA6326-97A6-4088-9453-A1923F573B29} 15' -ErrorAction SilentlyContinue).Data
            if ($conn -eq $true) {
                $bat = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue).Data
                $batStr = if ($null -ne $bat) { "$bat" } else { "-1" }
                $cur[$d.InstanceId] = @{ Name = $d.FriendlyName; Bat = $batStr }
                if (-not $firstRun -and -not $lastBt.ContainsKey($d.InstanceId)) {
                    [Console]::Out.WriteLine("BT:1|$($d.FriendlyName)|$batStr")
                    [Console]::Out.Flush()
                }
            }
        }
        if (-not $firstRun) {
            foreach ($id in @($lastBt.Keys)) {
                if (-not $cur.ContainsKey($id)) {
                    [Console]::Out.WriteLine("BT:0|$($lastBt[$id].Name)|-1")
                    [Console]::Out.Flush()
                }
            }
        }
        $lastBt = $cur
        $firstRun = $false
    } catch {}
    Start-Sleep -Milliseconds 2500
}
[IslandWmi]::Stop()
