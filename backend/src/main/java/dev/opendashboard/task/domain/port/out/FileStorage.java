package dev.opendashboard.task.domain.port.out;

import java.io.InputStream;
import java.util.Optional;

public interface FileStorage {

    void put(String key, InputStream content);

    Optional<InputStream> open(String key);

    void delete(String key);

    void deleteAll(String prefix);
}
