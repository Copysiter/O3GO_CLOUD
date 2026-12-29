/* vtouch — virtual multitouch touchscreen via /dev/uinput for redroid.
 * Legacy uinput_user_dev setup (most compatible) + pressure/touch_major so
 * Android InputReader registers the touch. Produces real hardware input
 * (deviceId>=0, no POLICY_FLAG_INJECTED) that anti-automation apps (e.g.
 * WhatsApp registration) accept, unlike `input tap` / scrcpy injection.
 *
 * Build (static musl, runs inside the redroid container, shared host kernel):
 *   docker run --rm -v $PWD:/src alpine sh -c \
 *     'printf "%s\n" https://mirror.yandex.ru/mirrors/alpine/latest-stable/main \
 *        https://mirror.yandex.ru/mirrors/alpine/latest-stable/community > /etc/apk/repositories; \
 *      apk add --no-cache gcc musl-dev linux-headers; \
 *      gcc -static -O2 -Wall /src/vtouch.c -o /src/vtouch'
 *
 * Bring-up inside a container (per boot):
 *   1. start the daemon holding a fifo open so it never gets EOF:
 *        mkfifo /data/local/tmp/vf
 *        setsid sh -c 'exec 4<>/data/local/tmp/vf; /data/local/tmp/vtouch 720 1520 <&4' &
 *   2. the kernel makes /devices/virtual/input/inputN with handler eventM, but
 *      redroid does NOT populate /dev/input — create the node by hand:
 *        EV=$(awk '/Name=.vtouch./{f=1} f&&/Handlers=/{print;exit}' /proc/bus/input/devices | grep -o 'event[0-9]*')
 *        mknod /dev/input/$EV c 13 $((64+${EV#event})); chown 0:1004 /dev/input/$EV; chmod 0660 /dev/input/$EV
 *   3. Android's InputReader only scans /dev/input at startup, so restart the
 *      framework once so it picks the device up:  stop; start
 *   NOTE: /dev/uinput and the input subsystem are SHARED across all containers
 *   (host kernel). Kill stray vtouch daemons in OTHER containers or their
 *   devices pollute the global event list and you read the wrong node.
 *
 * Usage:
 *   vtouch W H [tag]      daemon: device named "vtouch<tag>" (tag unique per
 *                         phone, because /proc/bus/input/devices is shared across
 *                         all containers); reads stdin lines
 *                           "T x y"            tap
 *                           "S x1 y1 x2 y2 ms" swipe
 *                           "D x y" / "M x y" / "U"  down / move / up
 *   vtouch W H self x y   self-test: create, wait, tap (x,y), hold 12s, exit
 */
#include <linux/uinput.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <fcntl.h>
#include <time.h>
#include <sys/ioctl.h>

static int fd;

static void emit(int type, int code, int val){
    struct input_event ie;
    memset(&ie, 0, sizeof(ie));
    ie.type = type; ie.code = code; ie.value = val;
    write(fd, &ie, sizeof(ie));
}
static void syn(void){ emit(EV_SYN, SYN_REPORT, 0); }
static void msleep(int ms){ struct timespec ts; ts.tv_sec = ms/1000; ts.tv_nsec = (ms%1000)*1000000L; nanosleep(&ts, 0); }

static int trk = 1;

static void down(int x, int y){
    emit(EV_ABS, ABS_MT_SLOT, 0);
    emit(EV_ABS, ABS_MT_TRACKING_ID, trk++);
    emit(EV_KEY, BTN_TOUCH, 1);
    emit(EV_ABS, ABS_MT_POSITION_X, x);
    emit(EV_ABS, ABS_MT_POSITION_Y, y);
    emit(EV_ABS, ABS_MT_TOUCH_MAJOR, 6);
    emit(EV_ABS, ABS_MT_PRESSURE, 50);
    emit(EV_ABS, ABS_X, x);
    emit(EV_ABS, ABS_Y, y);
    emit(EV_ABS, ABS_PRESSURE, 50);
    syn();
}
static void move(int x, int y){
    emit(EV_ABS, ABS_MT_SLOT, 0);
    emit(EV_ABS, ABS_MT_POSITION_X, x);
    emit(EV_ABS, ABS_MT_POSITION_Y, y);
    emit(EV_ABS, ABS_MT_TOUCH_MAJOR, 6);
    emit(EV_ABS, ABS_MT_PRESSURE, 50);
    emit(EV_ABS, ABS_X, x);
    emit(EV_ABS, ABS_Y, y);
    syn();
}
static void up(void){
    emit(EV_ABS, ABS_MT_SLOT, 0);
    emit(EV_ABS, ABS_MT_TRACKING_ID, -1);
    emit(EV_KEY, BTN_TOUCH, 0);
    emit(EV_ABS, ABS_PRESSURE, 0);
    syn();
}
static void tap(int x, int y){ down(x,y); msleep(80); up(); }
static void swipe(int x,int y,int x2,int y2,int ms){
    down(x,y);
    int steps = ms/10; if(steps<1) steps=1;
    for(int i=1;i<=steps;i++){ move(x+(x2-x)*i/steps, y+(y2-y)*i/steps); msleep(10); }
    up();
}

int main(int argc, char** argv){
    int W = argc>1?atoi(argv[1]):1080;
    int H = argc>2?atoi(argv[2]):2340;
    fd = open("/dev/uinput", O_WRONLY|O_NONBLOCK);
    if(fd<0){ perror("open /dev/uinput"); return 1; }

    ioctl(fd, UI_SET_EVBIT, EV_SYN);
    ioctl(fd, UI_SET_EVBIT, EV_KEY);
    ioctl(fd, UI_SET_KEYBIT, BTN_TOUCH);
    ioctl(fd, UI_SET_EVBIT, EV_ABS);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_SLOT);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_TRACKING_ID);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_POSITION_X);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_POSITION_Y);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_TOUCH_MAJOR);
    ioctl(fd, UI_SET_ABSBIT, ABS_MT_PRESSURE);
    ioctl(fd, UI_SET_ABSBIT, ABS_X);
    ioctl(fd, UI_SET_ABSBIT, ABS_Y);
    ioctl(fd, UI_SET_ABSBIT, ABS_PRESSURE);
    ioctl(fd, UI_SET_PROPBIT, INPUT_PROP_DIRECT);

    char devname[UINPUT_MAX_NAME_SIZE] = "vtouch";
    if(argc>3 && strcmp(argv[3],"self")!=0)
        snprintf(devname, sizeof(devname), "vtouch%s", argv[3]);

    struct uinput_user_dev uidev;
    memset(&uidev, 0, sizeof(uidev));
    strncpy(uidev.name, devname, UINPUT_MAX_NAME_SIZE-1);
    uidev.id.bustype = BUS_VIRTUAL;
    uidev.id.vendor = 0x1234; uidev.id.product = 0x5678; uidev.id.version = 1;
    uidev.absmin[ABS_MT_SLOT]=0;          uidev.absmax[ABS_MT_SLOT]=9;
    uidev.absmin[ABS_MT_TRACKING_ID]=0;   uidev.absmax[ABS_MT_TRACKING_ID]=65535;
    uidev.absmin[ABS_MT_POSITION_X]=0;    uidev.absmax[ABS_MT_POSITION_X]=W-1;
    uidev.absmin[ABS_MT_POSITION_Y]=0;    uidev.absmax[ABS_MT_POSITION_Y]=H-1;
    uidev.absmin[ABS_MT_TOUCH_MAJOR]=0;   uidev.absmax[ABS_MT_TOUCH_MAJOR]=255;
    uidev.absmin[ABS_MT_PRESSURE]=0;      uidev.absmax[ABS_MT_PRESSURE]=255;
    uidev.absmin[ABS_X]=0;                uidev.absmax[ABS_X]=W-1;
    uidev.absmin[ABS_Y]=0;                uidev.absmax[ABS_Y]=H-1;
    uidev.absmin[ABS_PRESSURE]=0;         uidev.absmax[ABS_PRESSURE]=255;
    if(write(fd, &uidev, sizeof(uidev)) < 0){ perror("write uidev"); return 2; }
    if(ioctl(fd, UI_DEV_CREATE) < 0){ perror("UI_DEV_CREATE"); return 3; }
    fprintf(stderr, "%s created %dx%d\n", devname, W, H);

    if(argc>4 && strcmp(argv[3],"self")==0){
        int x = atoi(argv[4]);
        int y = argc>5?atoi(argv[5]):H/2;
        msleep(2500);
        tap(x, y);
        fprintf(stderr, "self-tap %d %d done\n", x, y);
        msleep(12000);
        ioctl(fd, UI_DEV_DESTROY);
        return 0;
    }

    char line[160];
    while(fgets(line, sizeof(line), stdin)){
        int x,y,x2,y2,ms;
        if(sscanf(line,"T %d %d",&x,&y)==2) tap(x,y);
        else if(sscanf(line,"S %d %d %d %d %d",&x,&y,&x2,&y2,&ms)==5) swipe(x,y,x2,y2,ms);
        else if(sscanf(line,"D %d %d",&x,&y)==2) down(x,y);
        else if(sscanf(line,"M %d %d",&x,&y)==2) move(x,y);
        else if(line[0]=='U') up();
    }
    ioctl(fd, UI_DEV_DESTROY);
    close(fd);
    return 0;
}
