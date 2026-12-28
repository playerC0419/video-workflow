"""Resource headroom for the video engine. Read-only, no changes to Windows settings."""
import ctypes
import os
from pathlib import Path
import shutil
import threading

_once=threading.Lock()
def prepare_platform():
    """Fill Python's OS cache via its built-in Win32 fallback, without a blocking WMI roundtrip."""
    if os.name!="nt":return
    import platform
    with _once:
        original=getattr(platform,"_wmi_query",None)
        if original is None:return
        def native(*args):raise OSError("Use native Win32 version information")
        try:
            platform._wmi_query=native
            platform.uname()
            platform.processor()
        finally:
            platform._wmi_query=original

def headroom():
    if os.name!="nt":return {}
    class Stats(ctypes.Structure):
        _fields_=[("length",ctypes.c_ulong),("load",ctypes.c_ulong)]+[(k,ctypes.c_ulonglong) for k in
            ("physical","free","commit","available","virtual","virtualFree","extended")]
    m=Stats()
    m.length=ctypes.sizeof(m)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):return {}
    return dict(ramFreeMB=m.free//1048576,commitFreeMB=m.available//1048576,ramMB=m.physical//1048576,
                systemFreeMB=shutil.disk_usage(Path(os.environ["SystemRoot"]).anchor).free//1048576)
if __name__=="__main__":print(headroom())
