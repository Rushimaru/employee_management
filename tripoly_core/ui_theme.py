"""Commercial UI kit, high-DPI scaling, supersampled brand logo, and sidebar navigation."""

from __future__ import annotations

import sys
import tkinter as tk
from pathlib import Path
from tkinter import ttk
from typing import Any, Callable

from PIL import Image, ImageDraw, ImageTk

from .config import get_app_data_dir

PALETTE = {
    "nav_bg": "#0B1120",
    "nav_surface": "#111827",
    "nav_hover": "#1E293B",
    "nav_active": "#1D4ED8",
    "nav_text": "#F8FAFC",
    "nav_sub": "#94A3B8",
    "bg": "#F8FAFC",
    "card": "#FFFFFF",
    "card_alt": "#F1F5F9",
    "border": "#E2E8F0",
    "border_focus": "#3B82F6",
    "text": "#0F172A",
    "text_secondary": "#334155",
    "muted": "#64748B",
    "primary": "#2563EB",
    "primary_hover": "#1D4ED8",
    "secondary_bg": "#F1F5F9",
    "secondary_hover": "#E2E8F0",
    "secondary_fg": "#1E293B",
    "success_bg": "#DCFCE7",
    "success_fg": "#166534",
    "success_accent": "#16A34A",
    "success_hover": "#15803D",
    "warning_bg": "#FEF3C7",
    "warning_fg": "#92400E",
    "warning_accent": "#D97706",
    "danger_bg": "#FEE2E2",
    "danger_fg": "#991B1B",
    "danger_accent": "#DC2626",
    "danger_hover": "#B91C1C",
    "info_bg": "#E0F2FE",
    "info_fg": "#075985",
    "info_accent": "#0284C7",
}


def enable_windows_dpi_awareness() -> None:
    """Enable per-monitor/system DPI awareness so Tkinter renders crisply on Windows."""
    if sys.platform != "win32":
        return
    try:
        import ctypes

        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            import ctypes

            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def _render_brand_master_image(size: int = 256) -> Image.Image:
    """Render an anti-aliased architectural prism 'T' logo for TRIPOLY Studio."""
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(s * 0.04)
    radius = int(s * 0.22)
    # Deep navy rounded badge background
    draw.rounded_rectangle(
        (pad, pad, s - pad, s - pad),
        radius=radius,
        fill=(15, 23, 42, 255),
        outline=(59, 130, 246, 255),
        width=max(4, int(s * 0.025)),
    )

    # Inner subtle architectural grid accent ring
    cx, cy = s // 2, s // 2
    r_outer = int(s * 0.34)
    # Isometric hexagon facets forming a modern 3D studio mark
    top_pt = (cx, cy - r_outer)
    top_right = (cx + int(r_outer * 0.88), cy - int(r_outer * 0.48))
    bot_right = (cx + int(r_outer * 0.88), cy + int(r_outer * 0.48))
    bot_pt = (cx, cy + r_outer)
    bot_left = (cx - int(r_outer * 0.88), cy + int(r_outer * 0.48))
    top_left = (cx - int(r_outer * 0.88), cy - int(r_outer * 0.48))
    center = (cx, cy - int(s * 0.01))

    # Top facet (sky cyan), left facet (royal blue), right facet (deep indigo)
    draw.polygon([top_pt, top_right, center, top_left], fill=(56, 189, 248, 255))
    draw.polygon([top_left, center, bot_pt, bot_left], fill=(37, 99, 235, 255))
    draw.polygon([center, top_right, bot_right, bot_pt], fill=(30, 64, 175, 255))

    # Crisp white geometric 'T' overlay anchored on the cube
    bar_w = int(s * 0.44)
    bar_h = int(s * 0.085)
    stem_w = int(s * 0.115)
    top_y = cy - int(s * 0.16)
    draw.rounded_rectangle(
        (cx - bar_w // 2, top_y, cx + bar_w // 2, top_y + bar_h),
        radius=max(4, bar_h // 3),
        fill=(255, 255, 255, 255),
    )
    draw.rounded_rectangle(
        (cx - stem_w // 2, top_y + int(bar_h * 0.4), cx + stem_w // 2, cy + int(s * 0.24)),
        radius=max(4, stem_w // 3),
        fill=(255, 255, 255, 255),
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def _bundled_assets_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        candidate = Path(getattr(sys, "_MEIPASS")) / "tripoly_core" / "assets"
        if candidate.is_dir():
            return candidate
    return Path(__file__).resolve().parent / "assets"


def ensure_brand_assets(app_dir: Path | None = None) -> dict[str, Path]:
    """Return or generate crisp PNG and ICO brand assets."""
    if app_dir is None:
        bundled = _bundled_assets_dir()
        bundled_set = {
            "ico": bundled / "tripoly_brand_v2.ico",
            "logo_40": bundled / "tripoly_logo_40_v2.png",
            "logo_72": bundled / "tripoly_logo_72_v2.png",
            "tray_ico": bundled / "tripoly_tray.ico",
        }
        if all(p.is_file() for p in bundled_set.values()):
            return bundled_set

    base = app_dir or _bundled_assets_dir()
    try:
        base.mkdir(parents=True, exist_ok=True)
    except OSError:
        base = get_app_data_dir()
        base.mkdir(parents=True, exist_ok=True)

    icon_ico = base / "tripoly_brand_v2.ico"
    logo_40 = base / "tripoly_logo_40_v2.png"
    logo_72 = base / "tripoly_logo_72_v2.png"
    tray_ico = base / "tripoly_tray.ico"

    if not (icon_ico.exists() and logo_40.exists() and logo_72.exists() and tray_ico.exists()):
        master = _render_brand_master_image(256)
        master.resize((40, 40), Image.Resampling.LANCZOS).save(str(logo_40), format="PNG")
        master.resize((72, 72), Image.Resampling.LANCZOS).save(str(logo_72), format="PNG")
        master.save(str(icon_ico), format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128)])
        master.save(str(tray_ico), format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

    return {"ico": icon_ico, "logo_40": logo_40, "logo_72": logo_72, "tray_ico": tray_ico}


def apply_window_icon(win: tk.Misc, app_dir: Path | None = None) -> None:
    """Apply crisp window/taskbar icon to a Tk or Toplevel window."""
    assets = ensure_brand_assets(app_dir)
    try:
        if sys.platform == "win32" and hasattr(win, "iconbitmap"):
            win.iconbitmap(default=str(assets["ico"]))
    except Exception:
        pass
    try:
        img = ImageTk.PhotoImage(Image.open(assets["logo_40"]))
        if hasattr(win, "iconphoto"):
            win.iconphoto(True, img)
        setattr(win, "_tripoly_icon_ref", img)
    except Exception:
        pass


def load_logo_photo(size: int = 40, app_dir: Path | None = None) -> ImageTk.PhotoImage:
    """Return a PhotoImage of the TRIPOLY logo at 40px or 72px."""
    assets = ensure_brand_assets(app_dir)
    key = "logo_72" if size >= 60 else "logo_40"
    im = Image.open(assets[key])
    if im.size != (size, size):
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    return ImageTk.PhotoImage(im)


def apply_tripoly_theme(root: tk.Tk, app_dir: Path | None = None) -> ttk.Style:
    """Configure crisp, high-contrast commercial styling for ttk widgets."""
    enable_windows_dpi_awareness()
    apply_window_icon(root, app_dir)

    style = ttk.Style(root)
    try:
        style.theme_use("clam")
    except Exception:
        pass

    root.configure(bg=PALETTE["bg"])
    root.option_add("*Font", ("Segoe UI", 10))

    style.configure(".", background=PALETTE["bg"], foreground=PALETTE["text"], font=("Segoe UI", 10))
    style.configure("TFrame", background=PALETTE["bg"])
    style.configure("Card.TFrame", background=PALETTE["card"], relief="flat")
    style.configure("TLabel", background=PALETTE["bg"], foreground=PALETTE["text"])
    style.configure("Card.TLabel", background=PALETTE["card"], foreground=PALETTE["text"])
    style.configure("Muted.TLabel", background=PALETTE["bg"], foreground=PALETTE["muted"], font=("Segoe UI", 9))
    style.configure("CardMuted.TLabel", background=PALETTE["card"], foreground=PALETTE["muted"], font=("Segoe UI", 9))

    style.configure(
        "TEntry",
        fieldbackground="#FFFFFF",
        bordercolor=PALETTE["border"],
        lightcolor=PALETTE["border_focus"],
        darkcolor=PALETTE["border"],
        padding=(9, 7),
    )
    style.configure(
        "TCombobox",
        fieldbackground="#FFFFFF",
        bordercolor=PALETTE["border"],
        padding=(8, 6),
    )

    style.configure(
        "TCheckbutton",
        background=PALETTE["card"],
        foreground=PALETTE["text"],
        font=("Segoe UI", 9),
    )

    style.configure(
        "TScrollbar",
        background="#E2E8F0",
        troughcolor="#F8FAFC",
        bordercolor="#F8FAFC",
        arrowcolor="#475569",
    )

    style.configure(
        "Treeview",
        background="#FFFFFF",
        fieldbackground="#FFFFFF",
        foreground=PALETTE["text"],
        rowheight=32,
        borderwidth=0,
        font=("Segoe UI", 9),
    )
    style.configure(
        "Treeview.Heading",
        background="#F1F5F9",
        foreground="#334155",
        relief="flat",
        padding=(10, 8),
        font=("Segoe UI", 9, "bold"),
    )
    style.map("Treeview.Heading", background=[("active", "#E2E8F0")])
    style.map(
        "Treeview",
        background=[("selected", "#DBEAFE")],
        foreground=[("selected", "#1E3A8A")],
    )
    return style


class ModernButton(tk.Label):
    """Flat, hover-responsive button with clean padding and zero clunky ttk bevels."""

    VARIANTS = {
        "primary": (PALETTE["primary"], PALETTE["primary_hover"], "#FFFFFF", PALETTE["primary"]),
        "secondary": (PALETTE["secondary_bg"], PALETTE["secondary_hover"], PALETTE["secondary_fg"], PALETTE["border"]),
        "success": (PALETTE["success_accent"], PALETTE["success_hover"], "#FFFFFF", PALETTE["success_accent"]),
        "danger": (PALETTE["danger_accent"], PALETTE["danger_hover"], "#FFFFFF", PALETTE["danger_accent"]),
        "nav": ("#1E293B", "#334155", "#F8FAFC", "#334155"),
        "ghost": (PALETTE["card"], PALETTE["card_alt"], PALETTE["text_secondary"], PALETTE["border"]),
    }

    def __init__(
        self,
        parent: tk.Misc,
        text: str,
        command: Callable[[], None],
        variant: str = "secondary",
        padx: int = 14,
        pady: int = 7,
        font_size: int = 9,
    ) -> None:
        bg, hover, fg, border = self.VARIANTS.get(variant, self.VARIANTS["secondary"])
        self._bg = bg
        self._hover = hover
        self._command = command
        super().__init__(
            parent,
            text=text,
            bg=bg,
            fg=fg,
            font=("Segoe UI", font_size, "bold"),
            padx=padx,
            pady=pady,
            cursor="hand2",
            highlightbackground=border,
            highlightthickness=1,
            bd=0,
        )
        self.bind("<Enter>", lambda _e: self.configure(bg=self._hover))
        self.bind("<Leave>", lambda _e: self.configure(bg=self._bg))
        self.bind("<Button-1>", self._on_click)

    def _on_click(self, _event=None) -> None:
        if self._command:
            self._command()


class StatusPill(tk.Label):
    """Compact semantic status badge."""

    TONES = {
        "success": (PALETTE["success_bg"], PALETTE["success_fg"]),
        "warning": (PALETTE["warning_bg"], PALETTE["warning_fg"]),
        "danger": (PALETTE["danger_bg"], PALETTE["danger_fg"]),
        "info": (PALETTE["info_bg"], PALETTE["info_fg"]),
        "neutral": ("#E2E8F0", "#334155"),
    }

    def __init__(self, parent: tk.Misc, text: str = "", tone: str = "neutral") -> None:
        bg, fg = self.TONES.get(tone, self.TONES["neutral"])
        super().__init__(
            parent,
            text=f"  {text}  ",
            bg=bg,
            fg=fg,
            font=("Segoe UI", 8, "bold"),
            padx=6,
            pady=4,
        )

    def set_status(self, text: str, tone: str = "neutral") -> None:
        bg, fg = self.TONES.get(tone, self.TONES["neutral"])
        self.configure(text=f"  {text}  ", bg=bg, fg=fg)


class MetricCard(tk.Frame):
    """Commercial KPI card with top accent bar, tabular numeral, and hover feedback."""

    def __init__(
        self,
        parent: tk.Misc,
        title: str,
        value: str = "-",
        subtitle: str = "",
        accent: str = PALETTE["primary"],
        on_click: Callable[[], None] | None = None,
    ) -> None:
        super().__init__(
            parent,
            bg=PALETTE["card"],
            highlightbackground=PALETTE["border"],
            highlightthickness=1,
            bd=0,
        )
        self._accent = accent
        self._accent_bar = tk.Frame(self, bg=accent, height=3)
        self._accent_bar.pack(fill="x", side="top")

        body = tk.Frame(self, bg=PALETTE["card"], padx=16, pady=12)
        body.pack(fill="both", expand=True)

        self.title_lbl = tk.Label(
            body, text=title.upper(), bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 8, "bold")
        )
        self.title_lbl.pack(anchor="w")

        self.value_lbl = tk.Label(
            body, text=value, bg=PALETTE["card"], fg=PALETTE["text"], font=("Segoe UI", 18, "bold")
        )
        self.value_lbl.pack(anchor="w", pady=(4, 2))

        self.sub_lbl = tk.Label(
            body, text=subtitle, bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 8)
        )
        self.sub_lbl.pack(anchor="w")

        if on_click is not None:
            widgets = (self, body, self.title_lbl, self.value_lbl, self.sub_lbl)
            for w in widgets:
                w.configure(cursor="hand2")
                w.bind("<Button-1>", lambda _e: on_click())
            self.bind("<Enter>", lambda _e: self.configure(highlightbackground=self._accent))
            self.bind("<Leave>", lambda _e: self.configure(highlightbackground=PALETTE["border"]))

    def update_card(self, value: str, subtitle: str | None = None, accent: str | None = None) -> None:
        self.value_lbl.configure(text=value)
        if subtitle is not None:
            self.sub_lbl.configure(text=subtitle)
        if accent is not None:
            self._accent = accent
            self._accent_bar.configure(bg=accent)


class Card(tk.Frame):
    """Elevated white surface card with optional title/subtitle header."""

    def __init__(
        self,
        parent: tk.Misc,
        title: str = "",
        subtitle: str = "",
        padding: int = 16,
    ) -> None:
        super().__init__(
            parent,
            bg=PALETTE["card"],
            highlightbackground=PALETTE["border"],
            highlightthickness=1,
            bd=0,
        )
        self.body = tk.Frame(self, bg=PALETTE["card"], padx=padding, pady=padding)
        self.body.pack(fill="both", expand=True)

        if title:
            hdr = tk.Frame(self.body, bg=PALETTE["card"])
            hdr.pack(fill="x", pady=(0, 10))
            tk.Label(
                hdr, text=title, bg=PALETTE["card"], fg=PALETTE["text"], font=("Segoe UI", 11, "bold")
            ).pack(anchor="w")
            if subtitle:
                tk.Label(
                    hdr, text=subtitle, bg=PALETTE["card"], fg=PALETTE["muted"], font=("Segoe UI", 8)
                ).pack(anchor="w", pady=(1, 0))


class SidebarNav(tk.Frame):
    """Commercial dark left sidebar with brand logo, active indicator, and badge counts."""

    def __init__(
        self,
        parent: tk.Misc,
        brand_title: str,
        brand_sub: str,
        logo_photo: ImageTk.PhotoImage,
        items: list[tuple[str, str, str]],  # (key, icon_glyph, label)
        on_select: Callable[[str], None],
        width: int = 236,
    ) -> None:
        super().__init__(parent, bg=PALETTE["nav_bg"], width=width)
        self.pack_propagate(False)
        self._on_select = on_select
        self._logo_ref = logo_photo
        self._rows: dict[str, dict[str, Any]] = {}
        self._active_key: str = ""

        # Brand lockup
        brand = tk.Frame(self, bg=PALETTE["nav_bg"], padx=16, pady=18)
        brand.pack(fill="x")
        tk.Label(brand, image=logo_photo, bg=PALETTE["nav_bg"]).pack(side="left", padx=(0, 11))
        txt = tk.Frame(brand, bg=PALETTE["nav_bg"])
        txt.pack(side="left", fill="x")
        tk.Label(
            txt, text=brand_title, bg=PALETTE["nav_bg"], fg="#FFFFFF", font=("Segoe UI", 12, "bold")
        ).pack(anchor="w")
        tk.Label(
            txt, text=brand_sub, bg=PALETTE["nav_bg"], fg="#60A5FA", font=("Segoe UI", 8, "bold")
        ).pack(anchor="w")

        tk.Frame(self, bg="#1E293B", height=1).pack(fill="x", padx=14, pady=(0, 10))

        self.nav_container = tk.Frame(self, bg=PALETTE["nav_bg"], padx=10)
        self.nav_container.pack(fill="x")

        for key, icon, label in items:
            row = tk.Frame(self.nav_container, bg=PALETTE["nav_bg"], cursor="hand2")
            row.pack(fill="x", pady=2)

            indicator = tk.Frame(row, bg=PALETTE["nav_bg"], width=4)
            indicator.pack(side="left", fill="y")

            inner = tk.Frame(row, bg=PALETTE["nav_bg"], padx=10, pady=10)
            inner.pack(side="left", fill="both", expand=True)

            icon_lbl = tk.Label(
                inner, text=icon, bg=PALETTE["nav_bg"], fg=PALETTE["nav_sub"], font=("Segoe UI", 10)
            )
            icon_lbl.pack(side="left", padx=(0, 9))

            text_lbl = tk.Label(
                inner, text=label, bg=PALETTE["nav_bg"], fg="#CBD5E1", font=("Segoe UI", 9, "bold")
            )
            text_lbl.pack(side="left")

            badge_lbl = tk.Label(
                inner, text="", bg=PALETTE["nav_bg"], fg="#FCD34D", font=("Segoe UI", 8, "bold")
            )
            badge_lbl.pack(side="right")

            self._rows[key] = {
                "row": row,
                "indicator": indicator,
                "inner": inner,
                "icon": icon_lbl,
                "text": text_lbl,
                "badge": badge_lbl,
            }

            for w in (row, indicator, inner, icon_lbl, text_lbl, badge_lbl):
                w.bind("<Button-1>", lambda _e, k=key: self.select(k))
                w.bind("<Enter>", lambda _e, k=key: self._hover(k, True))
                w.bind("<Leave>", lambda _e, k=key: self._hover(k, False))

        self.footer = tk.Frame(self, bg=PALETTE["nav_surface"], padx=14, pady=14)
        self.footer.pack(side="bottom", fill="x")

    def _hover(self, key: str, entering: bool) -> None:
        if key == self._active_key:
            return
        bg = PALETTE["nav_hover"] if entering else PALETTE["nav_bg"]
        parts = self._rows[key]
        for k in ("row", "indicator", "inner", "icon", "text", "badge"):
            parts[k].configure(bg=bg)

    def select(self, key: str, trigger_callback: bool = True) -> None:
        self._active_key = key
        for k, parts in self._rows.items():
            is_active = k == key
            bg = "#1E293B" if is_active else PALETTE["nav_bg"]
            ind = "#3B82F6" if is_active else PALETTE["nav_bg"]
            fg = "#FFFFFF" if is_active else "#CBD5E1"
            icon_fg = "#60A5FA" if is_active else PALETTE["nav_sub"]
            parts["row"].configure(bg=bg)
            parts["inner"].configure(bg=bg)
            parts["indicator"].configure(bg=ind)
            parts["text"].configure(bg=bg, fg=fg)
            parts["icon"].configure(bg=bg, fg=icon_fg)
            parts["badge"].configure(bg=bg)
        if trigger_callback:
            self._on_select(key)

    def set_badge(self, key: str, count: int) -> None:
        if key not in self._rows:
            return
        self._rows[key]["badge"].configure(text=str(count) if count > 0 else "")


def create_scrolled_treeview(
    parent: tk.Misc,
    columns: list[tuple[str, str, int, str]],  # (col_id, heading, width, anchor)
    height: int = 12,
) -> ttk.Treeview:
    """Create a polished Treeview with vertical scrollbar and standard row tags."""
    wrap = tk.Frame(parent, bg=PALETTE["card"])
    wrap.pack(fill="both", expand=True)

    col_ids = [c[0] for c in columns]
    tree = ttk.Treeview(wrap, columns=col_ids, show="headings", height=height)
    vsb = ttk.Scrollbar(wrap, orient="vertical", command=tree.yview)
    tree.configure(yscrollcommand=vsb.set)

    for cid, heading, width, anchor in columns:
        tree.heading(cid, text=heading, anchor="w" if anchor == "w" else "center")
        tree.column(cid, width=width, anchor=anchor)

    configure_treeview_tags(tree)
    tree.pack(side="left", fill="both", expand=True)
    vsb.pack(side="right", fill="y")
    return tree


def format_hms(seconds: float) -> str:
    """Format seconds cleanly as HH:MM:SS."""
    total = max(0, int(seconds))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}"


def configure_treeview_tags(tree: ttk.Treeview) -> None:
    """Attach alternating row stripes and semantic approval status colors."""
    tree.tag_configure("odd", background="#FFFFFF")
    tree.tag_configure("even", background="#F8FAFC")
    tree.tag_configure("pending", background="#FFFBEB", foreground="#92400E")
    tree.tag_configure("approved", background="#F0FDF4", foreground="#166534")
    tree.tag_configure("rejected", background="#FEF2F2", foreground="#991B1B")
    tree.tag_configure("disabled", background="#F1F5F9", foreground="#475569")
