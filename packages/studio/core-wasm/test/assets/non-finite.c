// A stereo effect that writes NaN to every sample it outputs, the way a WebCLAP with a diverging filter does
// (live errors 1369-1371). Freestanding, no libc. Built with clang and wasm-ld (rustup ships one):
// clang --target=wasm32 -ffreestanding -nostdlib -O2 -I<clap>/include -c non-finite.c -o non-finite.o
// wasm-ld --no-entry --export=clap_entry --export=malloc --export-table --growable-table non-finite.o -o non-finite.wasm
#include <clap/clap.h>

extern unsigned char __heap_base;
static unsigned long heap_top = 0;

__attribute__((export_name("malloc"))) void *malloc(unsigned long size) {
    if (heap_top == 0) {heap_top = (unsigned long) &__heap_base;}
    const unsigned long start = (heap_top + 15) & ~15ul;
    const unsigned long end = start + size;
    const unsigned long available = __builtin_wasm_memory_size(0) * 65536ul;
    if (end > available && __builtin_wasm_memory_grow(0, (end - available + 65535) / 65536) == (unsigned long) -1) {
        return 0;
    }
    heap_top = end;
    return (void *) start;
}

static int equals(const char *a, const char *b) {
    while (*a != 0 && *a == *b) {a++; b++;}
    return *a == *b;
}

static void copy(char *target, const char *source) {
    while ((*target++ = *source++) != 0) {}
}

static const char *features[] = {CLAP_PLUGIN_FEATURE_AUDIO_EFFECT, CLAP_PLUGIN_FEATURE_STEREO, 0};

static const clap_plugin_descriptor_t descriptor = {
    .clap_version = CLAP_VERSION_INIT,
    .id = "test.non-finite",
    .name = "Non Finite",
    .vendor = "openDAW",
    .url = "", .manual_url = "", .support_url = "",
    .version = "1.0.0",
    .description = "Writes NaN to every output sample",
    .features = features
};

static bool plugin_init(const clap_plugin_t *plugin) {(void) plugin; return true;}

static void plugin_noop(const clap_plugin_t *plugin) {(void) plugin;}

static bool plugin_activate(const clap_plugin_t *plugin, double rate, uint32_t min, uint32_t max) {
    (void) plugin; (void) rate; (void) min; (void) max;
    return true;
}

static bool plugin_start(const clap_plugin_t *plugin) {(void) plugin; return true;}

static clap_process_status plugin_process(const clap_plugin_t *plugin, const clap_process_t *process) {
    (void) plugin;
    for (uint32_t channel = 0; channel < 2; channel++) {
        float *samples = process->audio_outputs[0].data32[channel];
        for (uint32_t frame = 0; frame < process->frames_count; frame++) {samples[frame] = __builtin_nanf("");}
    }
    return CLAP_PROCESS_CONTINUE;
}

static uint32_t ports_count(const clap_plugin_t *plugin, bool is_input) {(void) plugin; (void) is_input; return 1;}

static bool ports_get(const clap_plugin_t *plugin, uint32_t index, bool is_input, clap_audio_port_info_t *info) {
    (void) plugin;
    if (index > 0) {return false;}
    info->id = is_input ? 0 : 1;
    copy(info->name, is_input ? "In" : "Out");
    info->flags = CLAP_AUDIO_PORT_IS_MAIN;
    info->channel_count = 2;
    info->port_type = CLAP_PORT_STEREO;
    info->in_place_pair = CLAP_INVALID_ID;
    return true;
}

static const clap_plugin_audio_ports_t audio_ports = {.count = ports_count, .get = ports_get};

static const void *plugin_get_extension(const clap_plugin_t *plugin, const char *id) {
    (void) plugin;
    return equals(id, CLAP_EXT_AUDIO_PORTS) ? &audio_ports : 0;
}

static clap_plugin_t instance = {
    .desc = &descriptor, .plugin_data = 0, .init = plugin_init, .destroy = plugin_noop, .activate = plugin_activate,
    .deactivate = plugin_noop, .start_processing = plugin_start, .stop_processing = plugin_noop, .reset = plugin_noop,
    .process = plugin_process, .get_extension = plugin_get_extension, .on_main_thread = plugin_noop
};

static const clap_plugin_t *create(const clap_plugin_factory_t *factory, const clap_host_t *host, const char *plugin_id) {
    (void) factory; (void) host;
    return equals(plugin_id, descriptor.id) ? &instance : 0;
}

static uint32_t plugin_count(const clap_plugin_factory_t *factory) {(void) factory; return 1;}

static const clap_plugin_descriptor_t *plugin_descriptor(const clap_plugin_factory_t *factory, uint32_t index) {
    (void) factory;
    return index == 0 ? &descriptor : 0;
}

static const clap_plugin_factory_t factory = {
    .get_plugin_count = plugin_count, .get_plugin_descriptor = plugin_descriptor, .create_plugin = create
};

static bool entry_init(const char *path) {(void) path; return true;}

static void entry_deinit(void) {}

static const void *entry_get_factory(const char *id) {return equals(id, CLAP_PLUGIN_FACTORY_ID) ? &factory : 0;}

CLAP_EXPORT const clap_plugin_entry_t clap_entry = {
    .clap_version = CLAP_VERSION_INIT, .init = entry_init, .deinit = entry_deinit, .get_factory = entry_get_factory
};
