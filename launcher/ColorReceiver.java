package app.cloudephones.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;

// Explicit broadcast from the provisioning shell only. No network or storage permissions.
public final class ColorReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String rgb = intent.getStringExtra("rgb");
        if (rgb == null || !rgb.matches("[0-9A-Fa-f]{6}")) return;
        String light = intent.getStringExtra("light");
        if (light == null) light = rgb;
        if (!light.matches("[0-9A-Fa-f]{6}")) return;
        if (context.getSharedPreferences("home", 0).edit()
            .putInt("color", Color.parseColor("#" + rgb))
            .putInt("light", Color.parseColor("#" + light)).commit())
            setResultCode(1);
    }
}
