// Placar Studio Live.exe: abre o servidor sem janela, mostra o ícone na bandeja (Abrir painel, Liberar acesso remoto,
// Iniciar com o Windows, Encerrar placar) e sai da bandeja quando o servidor é encerrado por outro caminho.
// "--encerrar" fecha o servidor e o ícone. Compilado no próprio PC por launcher\compilar.ps1 (C# 5, .NET 4).
// Variáveis para teste: PORT, PLACAR_ROOT, PLACAR_DATA_ROOT, PLACAR_NO_BROWSER=1.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Programa
{
    const string ChaveInicio = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string NomeInicio = "Placar Studio Live";
    static string raiz, pidArquivo, nome;
    static int porta;
    static bool semNavegador;
    static NotifyIcon icone;
    static Control ui;
    static volatile bool encerrando;

    [STAThread]
    static int Main(string[] args)
    {
        raiz = Path.GetFullPath(Variavel("PLACAR_ROOT", AppDomain.CurrentDomain.BaseDirectory));
        string dados = Variavel("PLACAR_DATA_ROOT", Path.Combine(raiz, "data"));
        pidArquivo = Path.Combine(Path.GetFullPath(dados), "server.pid");
        int lida;
        porta = int.TryParse(Variavel("PORT", ""), out lida) && lida > 0 ? lida : 4567;
        semNavegador = Variavel("PLACAR_NO_BROWSER", "") == "1";
        nome = "PlacarStudioLive-" + porta;

        if (args.Length > 0 && args[0] == "--encerrar") { Encerrar(); return 0; }

        bool primeiro;
        Mutex unico = new Mutex(true, nome, out primeiro);
        if (!primeiro) { Sinalizar(nome + "-abrir"); return 0; }

        // Sinais escutados desde já: um "--encerrar" durante a abertura não se perde.
        Application.EnableVisualStyles();
        ui = new Control();
        IntPtr criar = ui.Handle;
        Escutar(nome + "-abrir", AbrirPainel);
        Escutar(nome + "-sair", delegate { Sair(true); });

        if (!Respondendo() && !IniciarServidor())
        {
            if (encerrando) { PararServidor(); return 0; }
            MessageBox.Show("Não foi possível iniciar o Placar Studio Live na porta " + porta + ".\nVerifique se outro programa está usando a porta.", "Placar Studio Live", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        if (encerrando) { PararServidor(); return 0; }
        AbrirPainel();

        icone = new NotifyIcon { Icon = Icone(), Text = "Placar Studio Live", Visible = true, ContextMenuStrip = Menu() };
        icone.DoubleClick += delegate { AbrirPainel(); };
        System.Windows.Forms.Timer vigia = new System.Windows.Forms.Timer { Interval = 2000 };
        vigia.Tick += delegate { if (!ServidorVivo()) Sair(false); };
        vigia.Start();
        Application.Run();
        GC.KeepAlive(unico);
        return 0;
    }

    static string Variavel(string chave, string padrao)
    {
        string valor = Environment.GetEnvironmentVariable(chave);
        return string.IsNullOrEmpty(valor) ? padrao : valor;
    }

    static ContextMenuStrip Menu()
    {
        ContextMenuStrip menu = new ContextMenuStrip();
        ToolStripMenuItem abrir = new ToolStripMenuItem("Abrir painel", null, delegate { AbrirPainel(); });
        abrir.Font = new Font(abrir.Font, FontStyle.Bold);
        menu.Items.Add(abrir);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Liberar acesso remoto", null, delegate { LiberarAcessoRemoto(); }));
        ToolStripMenuItem inicio = new ToolStripMenuItem("Iniciar com o Windows") { Checked = IniciaComWindows() };
        inicio.Click += delegate { inicio.Checked = AlternarInicio(!inicio.Checked); };
        menu.Items.Add(inicio);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Encerrar placar", null, delegate { Sair(true); }));
        return menu;
    }

    static Icon Icone()
    {
        try { Icon proprio = Icon.ExtractAssociatedIcon(Application.ExecutablePath); if (proprio != null) return proprio; } catch { }
        return SystemIcons.Application;
    }

    static string Url(string caminho) { return "http://127.0.0.1:" + porta + caminho; }

    static bool Respondendo()
    {
        try
        {
            HttpWebRequest pedido = (HttpWebRequest)WebRequest.Create(Url("/api/state"));
            pedido.Timeout = 1000;
            pedido.Proxy = null;
            using (HttpWebResponse resposta = (HttpWebResponse)pedido.GetResponse()) return resposta.StatusCode == HttpStatusCode.OK;
        }
        catch { return false; }
    }

    // Processo do servidor pelo server.pid, só se for mesmo um node.
    static Process ProcessoServidor()
    {
        try
        {
            int pid;
            if (!File.Exists(pidArquivo) || !int.TryParse(File.ReadAllText(pidArquivo).Trim(), out pid)) return null;
            Process processo = Process.GetProcessById(pid);
            return processo.ProcessName.Equals("node", StringComparison.OrdinalIgnoreCase) && !processo.HasExited ? processo : null;
        }
        catch { return null; }
    }

    static bool ServidorVivo() { return ProcessoServidor() != null; }

    static bool IniciarServidor()
    {
        string node = Path.Combine(raiz, @"runtime\node.exe");
        if (!File.Exists(node)) node = "node.exe";
        ProcessStartInfo info = new ProcessStartInfo(node, "\"" + Path.Combine(raiz, "server.js") + "\"")
        {
            WorkingDirectory = raiz,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        info.EnvironmentVariables["NO_OPEN"] = "1";
        try { Process.Start(info); } catch { return false; }
        for (int tentativa = 0; tentativa < 80 && !encerrando; tentativa++) { if (Respondendo()) return true; Thread.Sleep(200); }
        return false;
    }

    static void AbrirPainel()
    {
        if (semNavegador) return;
        try { Process.Start(Url("/control.html")); } catch { }
    }

    static void PararServidor()
    {
        try
        {
            HttpWebRequest pedido = (HttpWebRequest)WebRequest.Create(Url("/api/remote-panel/stop"));
            pedido.Method = "POST";
            pedido.ContentLength = 0;
            pedido.Timeout = 2000;
            pedido.Proxy = null;
            pedido.GetResponse().Close();
        }
        catch { }
        Process processo = ProcessoServidor();
        if (processo != null)
        {
            try { processo.Kill(); processo.WaitForExit(5000); } catch { }
        }
        try { File.Delete(pidArquivo); } catch { }
    }

    static void Sair(bool pararServidor)
    {
        if (pararServidor) PararServidor();
        if (icone != null) icone.Visible = false;
        Application.Exit();
    }

    // "--encerrar": pede ao ícone da bandeja para sair (ele para o servidor); sem ícone, para o servidor direto.
    static void Encerrar()
    {
        if (!Sinalizar(nome + "-sair")) PararServidor();
        for (int tentativa = 0; tentativa < 50 && (Respondendo() || ServidorVivo()); tentativa++) Thread.Sleep(200);
    }

    static bool Sinalizar(string evento)
    {
        try { using (EventWaitHandle sinal = EventWaitHandle.OpenExisting(evento)) sinal.Set(); return true; }
        catch { return false; }
    }

    static void Escutar(string evento, MethodInvoker acao)
    {
        bool sair = evento.EndsWith("-sair");
        EventWaitHandle sinal = new EventWaitHandle(false, EventResetMode.AutoReset, evento);
        Thread escuta = new Thread(delegate () { while (true) { sinal.WaitOne(); if (sair) encerrando = true; ui.BeginInvoke(acao); } }) { IsBackground = true };
        escuta.Start();
    }

    static void LiberarAcessoRemoto()
    {
        ProcessStartInfo info = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + Path.Combine(raiz, "PlacarStudio-Firewall.ps1") + "\"")
        {
            UseShellExecute = true,
            Verb = "runas",
            WindowStyle = ProcessWindowStyle.Hidden
        };
        Thread trabalho = new Thread(delegate ()
        {
            string titulo = "Acesso remoto";
            try
            {
                using (Process processo = Process.Start(info))
                {
                    processo.WaitForExit();
                    if (processo.ExitCode == 0) Aviso(titulo, "Liberado no Firewall do Windows. Agora ative \"Permitir alimentadores pela rede\" na guia Remoto.", ToolTipIcon.Info);
                    else Aviso(titulo, "Não foi possível liberar o acesso remoto.", ToolTipIcon.Error);
                }
            }
            catch (Win32Exception) { Aviso(titulo, "Liberação cancelada.", ToolTipIcon.Warning); }
        }) { IsBackground = true };
        trabalho.Start();
    }

    static void Aviso(string titulo, string texto, ToolTipIcon tipo)
    {
        ui.BeginInvoke((MethodInvoker)delegate { icone.ShowBalloonTip(6000, titulo, texto, tipo); });
    }

    static bool IniciaComWindows()
    {
        using (RegistryKey chave = Registry.CurrentUser.OpenSubKey(ChaveInicio))
        {
            object valor = chave == null ? null : chave.GetValue(NomeInicio);
            return valor != null && valor.ToString().Trim('"').Equals(Application.ExecutablePath, StringComparison.OrdinalIgnoreCase);
        }
    }

    static bool AlternarInicio(bool ligar)
    {
        try
        {
            using (RegistryKey chave = Registry.CurrentUser.CreateSubKey(ChaveInicio))
            {
                if (ligar) chave.SetValue(NomeInicio, "\"" + Application.ExecutablePath + "\"");
                else chave.DeleteValue(NomeInicio, false);
            }
        }
        catch { }
        return IniciaComWindows();
    }
}
