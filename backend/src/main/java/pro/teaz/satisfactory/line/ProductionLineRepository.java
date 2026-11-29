package pro.teaz.satisfactory.line;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductionLineRepository extends JpaRepository<ProductionLine, UUID> {

	List<ProductionLine> findByOwnerIdOrderByUpdatedAtDesc(String ownerId);

	Optional<ProductionLine> findByIdAndOwnerId(UUID id, String ownerId);
}
