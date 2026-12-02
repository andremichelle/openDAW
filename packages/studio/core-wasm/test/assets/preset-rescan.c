// A stereo pass-through with two parameters that changes them behind the host's back, the way Six Sines loads a
// preset (#588): the values change and the plugin asks for clap.params rescan(VALUES). Its state load rescans too.
// Built with emcc:
// emcc preset-rescan.c -O2 -I<clap>/include -o preset-rescan.wasm -sSTANDALONE_WASM=1 --no-entry
//      -sEXPORTED_FUNCTIONS=_malloc,_free -Wl,--export=clap_entry -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4MB
//      -sSTACK_SIZE=256KB -sALLOW_TABLE_GROWTH=1 -sERROR_ON_UNDEFINED_SYMBOLS=1
// Page messages: 1 loads the preset (a 0.75, b 0.5), 2 moves a to the double at byte 8 with a PARAM_VALUE event.

#include <clap/clap.h>
#include <clap/ext/draft/webview.h>
#include <stdlib.h>
#include <string.h>

#define PARAM_A 0
#define PARAM_B 1
#define PAGE_PRESET 1
#define PAGE_KNOB 2

void emscripten_notify_memory_growth(size_t index) {(void) index;}

typedef struct {
    clap_plugin_t plugin;
    const clap_host_t *host;
    const clap_host_params_t *host_params;
    const clap_host_state_t *host_state;
    double values[2];
    int pending_event;
} Rescan;

static const char *features[] = {CLAP_PLUGIN_FEATURE_AUDIO_EFFECT, CLAP_PLUGIN_FEATURE_STEREO, NULL};

static const clap_plugin_descriptor_t descriptor = {
    .clap_version = CLAP_VERSION_INIT,
    .id = "test.preset-rescan",
    .name = "Preset Rescan",
    .vendor = "openDAW",
    .url = "", .manual_url = "", .support_url = "",
    .version = "1.0.0",
    .description = "Changes its parameters behind the host's back and asks for a rescan",
    .features = features
};

static void rescan(Rescan *self) {
    if (self->host_params != NULL) {self->host_params->rescan(self->host, CLAP_PARAM_RESCAN_VALUES | CLAP_PARAM_RESCAN_TEXT);}
}

static void handle_event(Rescan *self, const clap_event_header_t *header) {
    if (header->space_id != CLAP_CORE_EVENT_SPACE_ID || header->type != CLAP_EVENT_PARAM_VALUE) {return;}
    const clap_event_param_value_t *param = (const clap_event_param_value_t *) header;
    if (param->param_id <= PARAM_B) {self->values[param->param_id] = param->value;}
}

static void drain(Rescan *self, const clap_output_events_t *out) {
    if (!self->pending_event) {return;}
    self->pending_event = 0;
    const clap_event_param_value_t value = {
        .header = {sizeof(value), 0, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_PARAM_VALUE, 0},
        .param_id = PARAM_A, .cookie = NULL, .note_id = -1, .port_index = -1, .channel = -1, .key = -1,
        .value = self->values[PARAM_A]
    };
    out->try_push(out, &value.header);
}

static bool rescan_init(const clap_plugin_t *plugin) {
    Rescan *self = (Rescan *) plugin->plugin_data;
    self->host_params = (const clap_host_params_t *) self->host->get_extension(self->host, CLAP_EXT_PARAMS);
    self->host_state = (const clap_host_state_t *) self->host->get_extension(self->host, CLAP_EXT_STATE);
    return true;
}

static void rescan_destroy(const clap_plugin_t *plugin) {free(plugin->plugin_data);}

static bool rescan_activate(const clap_plugin_t *plugin, double rate, uint32_t min, uint32_t max) {
    (void) plugin; (void) rate; (void) min; (void) max;
    return true;
}

static void rescan_noop(const clap_plugin_t *plugin) {(void) plugin;}

static bool rescan_start(const clap_plugin_t *plugin) {(void) plugin; return true;}

static clap_process_status rescan_process(const clap_plugin_t *plugin, const clap_process_t *process) {
    Rescan *self = (Rescan *) plugin->plugin_data;
    const uint32_t count = process->in_events->size(process->in_events);
    for (uint32_t index = 0; index < count; index++) {handle_event(self, process->in_events->get(process->in_events, index));}
    for (uint32_t channel = 0; channel < 2; channel++) {
        memcpy(process->audio_outputs[0].data32[channel], process->audio_inputs[0].data32[channel],
               process->frames_count * sizeof(float));
    }
    drain(self, process->out_events);
    return CLAP_PROCESS_CONTINUE;
}

static uint32_t ports_count(const clap_plugin_t *plugin, bool is_input) {(void) plugin; (void) is_input; return 1;}

static bool ports_get(const clap_plugin_t *plugin, uint32_t index, bool is_input, clap_audio_port_info_t *info) {
    (void) plugin;
    if (index > 0) {return false;}
    info->id = is_input ? 0 : 1;
    strcpy(info->name, is_input ? "In" : "Out");
    info->flags = CLAP_AUDIO_PORT_IS_MAIN;
    info->channel_count = 2;
    info->port_type = CLAP_PORT_STEREO;
    info->in_place_pair = CLAP_INVALID_ID;
    return true;
}

static const clap_plugin_audio_ports_t audio_ports = {.count = ports_count, .get = ports_get};

static uint32_t params_count(const clap_plugin_t *plugin) {(void) plugin; return 2;}

static bool params_get_info(const clap_plugin_t *plugin, uint32_t index, clap_param_info_t *info) {
    (void) plugin;
    if (index > PARAM_B) {return false;}
    memset(info, 0, sizeof(*info));
    info->id = index;
    info->flags = CLAP_PARAM_IS_AUTOMATABLE;
    strcpy(info->name, index == PARAM_A ? "a" : "b");
    info->min_value = 0.0;
    info->max_value = 1.0;
    info->default_value = 0.25;
    return true;
}

static bool params_get_value(const clap_plugin_t *plugin, clap_id id, double *value) {
    if (id > PARAM_B) {return false;}
    *value = ((Rescan *) plugin->plugin_data)->values[id];
    return true;
}

static bool params_value_to_text(const clap_plugin_t *plugin, clap_id id, double value, char *text, uint32_t size) {
    (void) plugin; (void) id; (void) value; (void) text; (void) size;
    return false;
}

static bool params_text_to_value(const clap_plugin_t *plugin, clap_id id, const char *text, double *value) {
    (void) plugin; (void) id; (void) text; (void) value;
    return false;
}

static void params_flush(const clap_plugin_t *plugin, const clap_input_events_t *in, const clap_output_events_t *out) {
    Rescan *self = (Rescan *) plugin->plugin_data;
    const uint32_t count = in->size(in);
    for (uint32_t index = 0; index < count; index++) {handle_event(self, in->get(in, index));}
    drain(self, out);
}

static const clap_plugin_params_t params = {
    .count = params_count, .get_info = params_get_info, .get_value = params_get_value,
    .value_to_text = params_value_to_text, .text_to_value = params_text_to_value, .flush = params_flush
};

static bool state_save(const clap_plugin_t *plugin, const clap_ostream_t *stream) {
    const Rescan *self = (const Rescan *) plugin->plugin_data;
    return stream->write(stream, self->values, sizeof(self->values)) == (int64_t) sizeof(self->values);
}

static bool state_load(const clap_plugin_t *plugin, const clap_istream_t *stream) {
    Rescan *self = (Rescan *) plugin->plugin_data;
    double values[2];
    if (stream->read(stream, values, sizeof(values)) != (int64_t) sizeof(values)) {return false;}
    memcpy(self->values, values, sizeof(values));
    rescan(self);
    return true;
}

static const clap_plugin_state_t state = {.save = state_save, .load = state_load};

static int32_t webview_get_uri(const clap_plugin_t *plugin, char *uri, uint32_t capacity) {
    (void) plugin;
    static const char page[] = "/index.html";
    if (capacity > 0 && uri != NULL) {strncpy(uri, page, capacity);}
    return (int32_t) sizeof(page);
}

static bool webview_get_resource(const clap_plugin_t *plugin, const char *path, char *mime, uint32_t capacity,
                                 const clap_ostream_t *stream) {
    (void) plugin; (void) path; (void) mime; (void) capacity; (void) stream;
    return false;
}

static bool webview_receive(const clap_plugin_t *plugin, const void *buffer, uint32_t size) {
    Rescan *self = (Rescan *) plugin->plugin_data;
    const uint8_t *bytes = (const uint8_t *) buffer;
    if (size < 1) {return false;}
    if (bytes[0] == PAGE_PRESET) {
        self->values[PARAM_A] = 0.75;
        self->values[PARAM_B] = 0.5;
        rescan(self);
        if (self->host_state != NULL) {self->host_state->mark_dirty(self->host);}
        return true;
    }
    if (bytes[0] == PAGE_KNOB && size >= 16) {
        memcpy(&self->values[PARAM_A], bytes + 8, 8);
        self->pending_event = 1;
        if (self->host_params != NULL) {self->host_params->request_flush(self->host);}
        return true;
    }
    return false;
}

static const clap_plugin_webview_t webview = {
    .get_uri = webview_get_uri, .get_resource = webview_get_resource, .receive = webview_receive
};

static const void *rescan_get_extension(const clap_plugin_t *plugin, const char *id) {
    (void) plugin;
    if (strcmp(id, CLAP_EXT_AUDIO_PORTS) == 0) {return &audio_ports;}
    if (strcmp(id, CLAP_EXT_PARAMS) == 0) {return &params;}
    if (strcmp(id, CLAP_EXT_STATE) == 0) {return &state;}
    if (strcmp(id, CLAP_EXT_WEBVIEW) == 0) {return &webview;}
    return NULL;
}

static const clap_plugin_t *create(const clap_plugin_factory_t *factory, const clap_host_t *host, const char *plugin_id) {
    (void) factory;
    if (strcmp(plugin_id, descriptor.id) != 0) {return NULL;}
    Rescan *self = (Rescan *) calloc(1, sizeof(Rescan));
    if (self == NULL) {return NULL;}
    self->host = host;
    self->values[PARAM_A] = 0.25;
    self->values[PARAM_B] = 0.25;
    self->plugin.desc = &descriptor;
    self->plugin.plugin_data = self;
    self->plugin.init = rescan_init;
    self->plugin.destroy = rescan_destroy;
    self->plugin.activate = rescan_activate;
    self->plugin.deactivate = rescan_noop;
    self->plugin.start_processing = rescan_start;
    self->plugin.stop_processing = rescan_noop;
    self->plugin.reset = rescan_noop;
    self->plugin.process = rescan_process;
    self->plugin.get_extension = rescan_get_extension;
    self->plugin.on_main_thread = rescan_noop;
    return &self->plugin;
}

static uint32_t plugin_count(const clap_plugin_factory_t *factory) {(void) factory; return 1;}

static const clap_plugin_descriptor_t *plugin_descriptor(const clap_plugin_factory_t *factory, uint32_t index) {
    (void) factory;
    return index == 0 ? &descriptor : NULL;
}

static const clap_plugin_factory_t factory = {
    .get_plugin_count = plugin_count, .get_plugin_descriptor = plugin_descriptor, .create_plugin = create
};

static bool entry_init(const char *path) {(void) path; return true;}

static void entry_deinit(void) {}

static const void *entry_get_factory(const char *id) {return strcmp(id, CLAP_PLUGIN_FACTORY_ID) == 0 ? &factory : NULL;}

CLAP_EXPORT const clap_plugin_entry_t clap_entry = {
    .clap_version = CLAP_VERSION_INIT, .init = entry_init, .deinit = entry_deinit, .get_factory = entry_get_factory
};
