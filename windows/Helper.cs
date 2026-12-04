using System;
using System.Globalization;
using System.IO;
using System.IO.Ports;
using System.Media;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume
{
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out uint count);
    int SetMasterVolumeLevel(float db, ref Guid context);
    int SetMasterVolumeLevelScalar(float level, ref Guid context);
    int GetMasterVolumeLevel(out float db);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float db, ref Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    int GetChannelVolumeLevel(uint channel, out float db);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    int Activate(ref Guid id, uint context, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object result);
    int OpenPropertyStore(uint access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}

[Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore
{
    int GetCount(out uint count);
    int GetAt(uint index, out PropertyKey key);
    int GetValue(ref PropertyKey key, out PropVariant value);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    int EnumAudioEndpoints(int dataFlow, uint stateMask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }

[StructLayout(LayoutKind.Sequential)]
struct PropertyKey
{
    public Guid Id;
    public uint Index;
}

[StructLayout(LayoutKind.Explicit)]
struct PropVariant
{
    [FieldOffset(0)] public ushort Type;
    [FieldOffset(8)] public IntPtr Pointer;
}

[StructLayout(LayoutKind.Sequential)]
struct MouseInput
{
    public int Dx, Dy;
    public uint MouseData, Flags, Time;
    public IntPtr ExtraInfo;
}

// MEMORYSTATUSEX.
[StructLayout(LayoutKind.Sequential)]
struct MemoryStatus
{
    public uint Length, MemoryLoad;
    public ulong TotalPhys, AvailPhys, TotalPageFile, AvailPageFile, TotalVirtual, AvailVirtual, AvailExtendedVirtual;
}

// INPUT with its mouse member, the largest of its union, so its size is the one SendInput checks.
[StructLayout(LayoutKind.Sequential)]
struct Input
{
    public uint Type;
    public MouseInput Mouse;
}

static class Helper
{
    [DllImport("kernel32.dll")]
    static extern uint SetThreadExecutionState(uint flags);
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PropVariant value);
    [DllImport("user32.dll")]
    static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("kernel32.dll")]
    static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

    const uint ES_CONTINUOUS = 0x80000000, ES_SYSTEM_REQUIRED = 0x1, ES_DISPLAY_REQUIRED = 0x2, ES_AWAYMODE_REQUIRED = 0x40;
    const uint INPUT_MOUSE = 0, MOUSEEVENTF_MOVE = 0x1;

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            if (args.Length == 3 && args[0] == "volume" && args[1] == "set") return SetVolume(args[2], false);
            // A level read earlier is put back with its mute.
            if (args.Length == 4 && args[0] == "volume" && args[1] == "set" && args[3] == "muted") return SetVolume(args[2], true);
            if (args.Length == 2 && args[0] == "volume" && args[1] == "get") return GetVolume();
            if (args.Length == 1 && args[0] == "keepawake") return Hold(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED);
            if (args.Length == 1 && args[0] == "display") return Hold(ES_CONTINUOUS | ES_DISPLAY_REQUIRED);
            if (args.Length == 1 && args[0] == "alarm-sound") return AlarmSound();
            if (args.Length == 1 && args[0] == "screen-on") return ScreenOn();
            // The sleep test's wake shows the screen the way the morning does, then says it is back; both run even if one fails.
            if (args.Length == 3 && args[0] == "screen-on") return ScreenOn() | Notify(args[1], args[2]);
            if (args.Length == 1 && args[0] == "sleep") return Sleep();
            if (args.Length == 3 && args[0] == "notify") return Notify(args[1], args[2]);
            if (args.Length == 3 && args[0] == "relay" && (args[2] == "on" || args[2] == "off")) return Relay(args[1], args[2] == "on");
            if (args.Length == 1 && args[0] == "ports") return Ports();
            if (args.Length == 1 && args[0] == "memory") return Memory();
            Fail("usage: volume set <0..1> [muted] | volume get | keepawake | display | screen-on [<title> <text>] | sleep | notify <title> <text> | relay <COMx> on|off | ports | memory");
        }
        catch (Exception error)
        {
            Fail(error.Message);
        }
        return 1;
    }

    static void Fail(string message)
    {
        Console.Error.WriteLine(message);
    }

    static IMMDevice DefaultDevice()
    {
        var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice device;
        Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
        return device;
    }

    static IAudioEndpointVolume EndpointVolume(IMMDevice device)
    {
        var id = typeof(IAudioEndpointVolume).GUID;
        object endpoint;
        Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, IntPtr.Zero, out endpoint));
        return (IAudioEndpointVolume)endpoint;
    }

    static string DeviceName(IMMDevice device)
    {
        IPropertyStore store;
        Marshal.ThrowExceptionForHR(device.OpenPropertyStore(0, out store));
        var key = new PropertyKey { Id = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), Index = 14 };
        PropVariant value;
        Marshal.ThrowExceptionForHR(store.GetValue(ref key, out value));
        var name = Marshal.PtrToStringUni(value.Pointer);
        PropVariantClear(ref value);
        return name;
    }

    static int SetVolume(string text, bool mute)
    {
        float level;
        if (!float.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out level) || level < 0 || level > 1)
        {
            Fail("volume must be between 0 and 1");
            return 1;
        }
        var volume = EndpointVolume(DefaultDevice());
        var context = Guid.Empty;
        Marshal.ThrowExceptionForHR(volume.SetMute(mute, ref context));
        Marshal.ThrowExceptionForHR(volume.SetMasterVolumeLevelScalar(level, ref context));
        return 0;
    }

    static int GetVolume()
    {
        var device = DefaultDevice();
        var volume = EndpointVolume(device);
        float level;
        bool muted;
        Marshal.ThrowExceptionForHR(volume.GetMasterVolumeLevelScalar(out level));
        Marshal.ThrowExceptionForHR(volume.GetMute(out muted));
        Console.WriteLine(level.ToString("0.00", CultureInfo.InvariantCulture) + " " + muted + " " + DeviceName(device));
        return 0;
    }

    static int Hold(uint flags)
    {
        SetThreadExecutionState(flags);
        // The server holds our stdin open; when it dies the pipe closes and the power request ends with us.
        var buffer = new byte[256];
        using (var input = Console.OpenStandardInput())
            while (input.Read(buffer, 0, buffer.Length) > 0) { }
        return 0;
    }

    // The fallback when the alarm page is not running: three beeps, a pause, and again, until the server ends this process.
    static int AlarmSound()
    {
        const int rate = 44100;
        const int beepSamples = rate / 5;
        const int gapSamples = rate * 15 / 100;
        const int fadeSamples = rate / 200;
        var samples = new short[3 * beepSamples + 2 * gapSamples + rate * 6 / 10];
        for (int beep = 0; beep < 3; beep++)
        {
            int start = beep * (beepSamples + gapSamples);
            for (int i = 0; i < beepSamples; i++)
            {
                double fade = Math.Min(1.0, Math.Min(i, beepSamples - 1 - i) / (double)fadeSamples);
                samples[start + i] = (short)(Math.Sin(2 * Math.PI * 880 * i / rate) * fade * 32000);
            }
        }
        var wav = new MemoryStream();
        var writer = new BinaryWriter(wav);
        writer.Write(new[] { 'R', 'I', 'F', 'F' });
        writer.Write(36 + samples.Length * 2);
        writer.Write(new[] { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' });
        writer.Write(16);
        writer.Write((short)1);
        writer.Write((short)1);
        writer.Write(rate);
        writer.Write(rate * 2);
        writer.Write((short)2);
        writer.Write((short)16);
        writer.Write(new[] { 'd', 'a', 't', 'a' });
        writer.Write(samples.Length * 2);
        foreach (var sample in samples) writer.Write(sample);
        wav.Position = 0;
        new SoundPlayer(wav).PlayLooping();
        Thread.Sleep(Timeout.Infinite);
        return 0;
    }

    // After the screen-off key, or a wake by a timer, Windows keeps the screen dark until there is input, and a display request
    // alone does not always bring it back. A one-pixel move out and back is input with nothing to see.
    static int ScreenOn()
    {
        SetThreadExecutionState(ES_DISPLAY_REQUIRED);
        var nudge = new[] { Nudge(1), Nudge(-1) };
        if (SendInput((uint)nudge.Length, nudge, Marshal.SizeOf(typeof(Input))) == nudge.Length) return 0;
        Fail("the input that turns the screen on was blocked");
        return 1;
    }

    static Input Nudge(int dx)
    {
        return new Input { Type = INPUT_MOUSE, Mouse = new MouseInput { Dx = dx, Flags = MOUSEEVENTF_MOVE } };
    }

    // Suspend, never hibernate: the wake test must exercise the same sleep the alarm has to wake from. Blocks until the laptop resumes.
    static int Sleep()
    {
        return Application.SetSuspendState(PowerState.Suspend, false, false) ? 0 : 1;
    }

    // A balloon only renders while its thread pumps messages.
    static int Notify(string title, string text)
    {
        using (var icon = new NotifyIcon { Icon = System.Drawing.SystemIcons.Information, Visible = true })
        using (var timer = new System.Windows.Forms.Timer { Interval = 10000 })
        {
            timer.Tick += (sender, e) => Application.ExitThread();
            icon.ShowBalloonTip(10000, title, text, ToolTipIcon.Info);
            timer.Start();
            Application.Run();
            icon.Visible = false;
        }
        return 0;
    }

    // Free physical memory and the commit still available, in whole MB. With no commit left Windows cannot start anything,
    // not even this helper.
    static int Memory()
    {
        var status = new MemoryStatus { Length = (uint)Marshal.SizeOf(typeof(MemoryStatus)) };
        if (!GlobalMemoryStatusEx(ref status))
        {
            Fail("the memory status could not be read");
            return 1;
        }
        Console.WriteLine((status.AvailPhys >> 20) + " " + (status.AvailPageFile >> 20));
        return 0;
    }

    static int Ports()
    {
        foreach (string port in SerialPort.GetPortNames()) Console.WriteLine(port);
        return 0;
    }

    static int Relay(string port, bool on)
    {
        using (var serial = new SerialPort(port, 9600))
        {
            serial.Open();
            var bytes = on ? new byte[] { 0xA0, 0x01, 0x01, 0xA2 } : new byte[] { 0xA0, 0x01, 0x00, 0xA1 };
            serial.Write(bytes, 0, bytes.Length);
            serial.BaseStream.Flush();
        }
        return 0;
    }
}
