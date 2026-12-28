"""Display geometry presets. No changes to Android device identity."""
from proxies import UserError

BASIC = "basic"
ALL = {   # id: (maker, model, width, height, density, page width, page height)
    BASIC: ("", "Обычный, лёгкий", 720, 1520, 320, 360, 760),
    "galaxy-s25-ultra": ("Samsung", "Galaxy S25 Ultra", 1440, 3120, 560, 412, 891),
    "galaxy-s24": ("Samsung", "Galaxy S24", 1080, 2340, 480, 360, 780),
    "galaxy-s23": ("Samsung", "Galaxy S23", 1080, 2340, 480, 360, 780),
    "galaxy-a54": ("Samsung", "Galaxy A54", 1080, 2340, 420, 412, 892),
    "galaxy-a36": ("Samsung", "Galaxy A36", 1080, 2408, 420, 412, 918),
    "galaxy-z-flip7": ("Samsung", "Galaxy Z Flip 7", 1080, 2520, 480, 360, 840),
    "pixel-7": ("Google", "Pixel 7", 1080, 2400, 420, 412, 915),
    "pixel-8": ("Google", "Pixel 8", 1080, 2400, 420, 412, 915),
    "pixel-8-pro": ("Google", "Pixel 8 Pro", 1344, 2992, 480, 448, 997),
    "pixel-9-pro": ("Google", "Pixel 9 Pro", 1280, 2856, 480, 427, 952),
    "oneplus-12": ("OnePlus", "12", 1440, 3168, 560, 412, 905),
    "oneplus-nord-4": ("OnePlus", "Nord 4", 1080, 2772, 480, 360, 924)}



def get(key):
    if key not in ALL:
        raise UserError("Такого экрана в списке нет")
    return ALL[key]


def listing():
    return [{"id": k, "maker": x[0], "model": x[1], "width": x[2], "height": x[3], "page": [x[5], x[6]]} for k, x in ALL.items()]


def shape(key):
    maker, model, width, height = ALL.get(key, ALL[BASIC])[:4]
    return {"id": key if key in ALL else BASIC, "title": f"{maker} {model}".strip(), "width": width, "height": height}
