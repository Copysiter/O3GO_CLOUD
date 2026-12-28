package app.cloudephones.home;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import java.util.ArrayList;
import java.util.List;

public final class Home extends Activity {
    private static final String APPS = "android.intent.action.ALL_APPS";
    private boolean drawer;
    private float downX, downY;
    private int ink;
    private final List<ResolveInfo> apps = new ArrayList<>();

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout stack(boolean vertical) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(vertical ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER);
        return box;
    }

    private void label(TextView view, int size) {
        view.setTextColor(ink);
        view.setTextSize(size);
        view.setGravity(Gravity.CENTER);
        view.setSingleLine(true);
        view.setEllipsize(TextUtils.TruncateAt.END);
    }

    // Only the system apps bundled with Redroid get a themed glyph.
    private int glyph(String pkg) {
        switch (pkg) {
            case "com.android.calendar": return R.drawable.calendardays;
            case "com.android.camera2": return R.drawable.camera;
            case "com.android.contacts": return R.drawable.userround;
            case "com.android.deskclock": return R.drawable.clock;
            case "com.android.gallery3d": return R.drawable.image;
            case "com.android.settings": return R.drawable.settings;
            case "com.android.documentsui": return R.drawable.folder;
            case "com.android.quicksearchbox": return R.drawable.search;
            case "org.chromium.webview_shell": return R.drawable.globe;
            default: return 0;
        }
    }

    private int dockOrder(ResolveInfo info) {
        if ((info.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) == 0) return 0;
        switch (info.activityInfo.packageName) {
            case "org.chromium.webview_shell": return 1;
            case "com.android.documentsui": return 2;
            case "com.android.gallery3d": return 3;
            case "com.android.settings": return 4;
            default: return 5;
        }
    }

    private View tile(ResolveInfo info, boolean showName) {
        PackageManager pm = getPackageManager();
        String pkg = info.activityInfo.packageName;
        CharSequence name = info.loadLabel(pm);
        LinearLayout tile = stack(true);
        tile.setContentDescription(name);
        tile.setFocusable(true);
        ImageView icon = new ImageView(this);
        int glyph = glyph(pkg);
        if (glyph != 0 && (info.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0) {
            GradientDrawable disc = new GradientDrawable();
            disc.setShape(GradientDrawable.OVAL);
            disc.setColor(ink == Color.WHITE ? 0x24ffffff : 0x14000000);
            icon.setBackground(disc);
            icon.setImageResource(glyph);
            icon.setColorFilter(ink);
            icon.setPadding(dp(12), dp(12), dp(12), dp(12));
        } else {
            icon.setImageDrawable(info.loadIcon(pm));
        }
        tile.addView(icon, dp(48), dp(48));
        if (showName) {
            TextView title = new TextView(this);
            label(title, 12);
            title.setText(name);
            title.setPadding(dp(3), dp(5), dp(3), 0);
            tile.addView(title, -1, -2);
        }
        tile.setOnClickListener(v -> {
            try {
                startActivity(Intent.makeMainActivity(new android.content.ComponentName(pkg, info.activityInfo.name)));
            } catch (RuntimeException e) {
                Toast.makeText(this, name, Toast.LENGTH_SHORT).show();
            }
        });
        tile.setOnLongClickListener(v -> {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
            return true;
        });
        return tile;
    }

    private void render() {
        SharedPreferences prefs = getSharedPreferences("home", 0);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        int dark = prefs.getInt("color", 0xff35465d);
        int bg = night ? dark : prefs.getInt("light", dark);
        boolean light = Color.luminance(bg) > 0.18;
        ink = light ? Color.BLACK : Color.WHITE;
        Window window = getWindow();
        window.setStatusBarColor(bg);
        window.setNavigationBarColor(bg);
        int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                   WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        window.getDecorView();
        WindowInsetsController controller = window.getInsetsController();
        if (controller != null) controller.setSystemBarsAppearance(light ? bars : 0, bars);

        LinearLayout root = stack(true);
        root.setBackgroundColor(bg);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(edges.left + dp(12), edges.top, edges.right + dp(12), edges.bottom + dp(8));
            return insets;
        });
        if (drawer) {
            GridView grid = new GridView(this);
            grid.setNumColumns(4);
            grid.setPadding(0, dp(12), 0, dp(12));
            grid.setAdapter(new BaseAdapter() {
                public int getCount() { return apps.size(); }
                public Object getItem(int i) { return apps.get(i); }
                public long getItemId(int i) { return i; }
                public View getView(int i, View old, ViewGroup parent) {
                    View item = tile(apps.get(i), true);
                    item.setLayoutParams(new AbsListView.LayoutParams(-1, dp(94)));
                    return item;
                }
            });
            root.addView(grid, -1, -1);
        } else {
            root.addView(new Space(this), new LinearLayout.LayoutParams(0, 0, 1));
            TextClock time = new TextClock(this);
            label(time, 64);
            time.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL));
            time.setFormat12Hour("h:mm");
            time.setFormat24Hour("HH:mm");
            root.addView(time, -1, -2);
            TextClock date = new TextClock(this);
            label(date, 16);
            date.setFormat12Hour("EEE, d MMMM");
            date.setFormat24Hour("EEE, d MMMM");
            root.addView(date, -1, -2);
            root.addView(new Space(this), new LinearLayout.LayoutParams(0, 0, 3));
            ImageButton all = new ImageButton(this);
            all.setContentDescription("All apps");
            all.setImageResource(R.drawable.chevronup);
            all.setColorFilter(ink);
            all.setBackgroundColor(Color.TRANSPARENT);
            all.setOnClickListener(v -> show(true));
            root.addView(all, dp(64), dp(54));
            LinearLayout dock = stack(false);
            for (int i = 0; i < Math.min(4, apps.size()); i++)
                dock.addView(tile(apps.get(i), false), new LinearLayout.LayoutParams(0, dp(76), 1));
            root.addView(dock, -1, -2);
        }
        setContentView(root);
    }

    private void show(boolean all) {
        drawer = all;
        render();
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        drawer = APPS.equals(getIntent().getAction());
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        drawer = APPS.equals(intent.getAction());
    }
    @Override protected void onResume() {
        super.onResume();
        PackageManager pm = getPackageManager();
        apps.clear();
        apps.addAll(pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0));
        apps.sort(new ResolveInfo.DisplayNameComparator(pm));
        // Keep installed apps ahead of the bundled system tools in the dock.
        if (!drawer) apps.sort((a,b) -> Integer.compare(dockOrder(a), dockOrder(b)));
        render();
    }
    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            downY = event.getY();
            downX = event.getX();
        }
        if (!drawer && event.getActionMasked() == MotionEvent.ACTION_UP &&
            downY - event.getY() > dp(54) && downY - event.getY() > Math.abs(event.getX() - downX)) {
            event.setAction(MotionEvent.ACTION_CANCEL);
            super.dispatchTouchEvent(event);
            show(true);
            return true;
        }
        return super.dispatchTouchEvent(event);
    }
    @Override public void onBackPressed() {
        if (drawer) show(false);
    }
}
