$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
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
$KEY_CONN = '{83DA6326-97A6-4088-9453-A1923F573B29} 15'
$KEY_BAT  = '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'
$KEY_CID  = 'DEVPKEY_Device_ContainerId'

$lastBt = @{}
$firstRun = $true
while ($true) {
    if ($parentPid -gt 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
    try {
        $cur = @{}
        # 1. Gather all present Bluetooth + Hands-Free (System/MEDIA) devices in one fast pass
        $btDevs = Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
            $_.InstanceId -match '^BTHENUM\\DEV_' -or $_.InstanceId -match '^BTHLE\\DEV_'
        }

        # Check which ones are currently connected
        $connectedDevs = @()
        foreach ($d in $btDevs) {
            $conn = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName $KEY_CONN -ErrorAction SilentlyContinue).Data
            if ($conn -eq $true) {
                $connectedDevs += $d
            }
        }

        # 2. Only scan sibling HFP/BLE battery nodes (by ContainerId) when at least one BT device is connected
        $cidBat = @{}
        if ($connectedDevs.Count -gt 0) {
            $siblings = Get-PnpDevice -Class Bluetooth,System,MEDIA -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
                $_.InstanceId -match 'BTHHFENUM|BTHLE\\DEV_|BTHENUM\\DEV_|BTHENUM\\\{0000111E'
            }
            foreach ($s in $siblings) {
                $bVal = (Get-PnpDeviceProperty -InstanceId $s.InstanceId -KeyName $KEY_BAT -ErrorAction SilentlyContinue).Data
                if ($null -ne $bVal -and [int]$bVal -ge 0 -and [int]$bVal -le 100) {
                    $scid = (Get-PnpDeviceProperty -InstanceId $s.InstanceId -KeyName $KEY_CID -ErrorAction SilentlyContinue).Data
                    if ($scid) { $cidBat["$scid"] = [int]$bVal }
                }
            }
        }

        foreach ($d in $connectedDevs) {
            $bat = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName $KEY_BAT -ErrorAction SilentlyContinue).Data
            if ($null -eq $bat) {
                $dcid = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName $KEY_CID -ErrorAction SilentlyContinue).Data
                if ($dcid -and $cidBat.ContainsKey("$dcid")) {
                    $bat = $cidBat["$dcid"]
                }
            }
            $batInt = if ($null -ne $bat -and [int]$bat -ge 0 -and [int]$bat -le 100) { [int]$bat } else { -1 }
            $cur[$d.InstanceId] = @{ Name = $d.FriendlyName; Bat = $batInt }

            if (-not $firstRun) {
                if (-not $lastBt.ContainsKey($d.InstanceId)) {
                    [Console]::Out.WriteLine("BT:1|$($d.FriendlyName)|$batInt")
                    [Console]::Out.Flush()
                } elseif ($lastBt[$d.InstanceId].Bat -eq -1 -and $batInt -ge 0) {
                    # HFP battery often reports 1-4 seconds after initial connect: push live update!
                    [Console]::Out.WriteLine("BT:1|$($d.FriendlyName)|$batInt")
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
    Start-Sleep -Milliseconds 2200
}
[IslandWmi]::Stop()
