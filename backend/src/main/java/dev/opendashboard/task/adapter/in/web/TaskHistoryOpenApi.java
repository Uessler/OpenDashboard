package dev.opendashboard.task.adapter.in.web;

import io.swagger.v3.core.converter.ModelConverters;
import io.swagger.v3.oas.models.media.ArraySchema;
import io.swagger.v3.oas.models.media.ComposedSchema;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.media.StringSchema;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
class TaskHistoryOpenApi {

    @Bean
    OpenApiCustomizer taskHistoryValues() {
        return document -> {
            var components = document.getComponents();
            var entry = components.getSchemas().get("HistoryEntry");
            if (entry == null) {
                return;
            }
            var models = ModelConverters.getInstance();
            models.readAll(TaskDetailsDtos.HistoryReference.class).forEach(components::addSchemas);
            models.readAll(TaskDetailsDtos.HistoryAttachment.class).forEach(components::addSchemas);
            models.readAll(TimeEntryDtos.HistoryTimeEntry.class).forEach(components::addSchemas);
            addHistoryValues(entry);
            addHistoryValues(components.getSchemas().get("HomeActivity"));
        };
    }

    private static void addHistoryValues(Schema<?> entry) {
        if (entry != null) {
            entry.addProperty("oldValue", historyValue());
            entry.addProperty("newValue", historyValue());
        }
    }

    private static Schema<?> historyValue() {
        return new ComposedSchema()
                .addOneOfItem(new StringSchema().nullable(true))
                .addOneOfItem(reference("HistoryReference"))
                .addOneOfItem(reference("HistoryAttachment"))
                .addOneOfItem(reference("HistoryTimeEntry"))
                .addOneOfItem(new ArraySchema().items(reference("Label")));
    }

    private static Schema<?> reference(String name) {
        return new Schema<>().$ref("#/components/schemas/" + name);
    }
}
